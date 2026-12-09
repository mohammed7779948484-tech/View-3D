/**
 * Electron main process: the window and all disk access (docs/ARCHITECTURE.md section 9).
 * The window is locked down: no Node in the renderer, no popups, no navigation, no network.
 * The renderer never names a file: it asks through the preload bridge, and this process shows the
 * native dialog and remembers the current project file.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDesignDocument } from '../../src/core/index';
import type { OpenResult, SaveRequest, SaveResult } from '../shared/project-api';
import { readProjectFile, writeBinaryFile, writeProjectFile } from './project-files';
import { loadCatalogFile, saveCatalogFile } from './catalog-file';
import { PASCAL_PAGE_URL, PASCAL_SCHEME, pascalFilePath } from './pascal-protocol';

const RENDERER_HTML = join(import.meta.dirname, '../renderer/index.html');
const PRELOAD = join(import.meta.dirname, '../preload/index.cjs');
/** The Pascal window's own, narrower bridge (`window.view3dPascal`: loadProject, saveScene). */
const PASCAL_PRELOAD = join(import.meta.dirname, '../preload/pascal.cjs');
/** Every remote scheme. The app is fully local (decisions/0007), so any such request is refused. */
const REMOTE_SCHEMES = ['http:', 'https:', 'ws:', 'wss:'];
/** The page may load its own files and nothing else from the disk; all other disk access goes through this process. */
const RENDERER_DIR = dirname(RENDERER_HTML);

function allowedRequest(url: string): boolean {
  const { protocol } = new URL(url);
  if (REMOTE_SCHEMES.includes(protocol)) return false;
  if (protocol !== 'file:') return true;
  const inside = relative(RENDERER_DIR, fileURLToPath(url));
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
}
const PROJECT_FILTERS = [{ name: 'View-3D project', extensions: ['json'] }];
const SCAN_FILTERS = [{ name: 'Room scan (RoomTrace JSON)', extensions: ['json'] }];
const PDF_FILTERS = [{ name: 'PDF', extensions: ['pdf'] }];
/** Characters Windows does not allow in a file name. */
const NOT_IN_FILE_NAMES = /[\\/:*?"<>|]/g;
/** A project file is a few hundred kilobytes; anything far bigger is not one of ours. */
const MAX_PROJECT_TEXT = 50_000_000;

// Pascal's window (decisions/0008, phase 1) gets its own origin, view3d://app/, serving the same folder as the
// page: Pascal asks for absolute paths like /icons/... that file:// would send to the drive root. Standard and
// secure, so `/` resolves and WebGPU (secure contexts only) is offered. Must be registered before `ready`.
protocol.registerSchemesAsPrivileged([{ scheme: PASCAL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

/** Pascal's editor window while it is open; one at a time. */
let pascalWindow: BrowserWindow | null = null;
/** The project the main window asked Pascal to open (a design document or a saved scene), or none (test shop). */
let pascalProject: string | null = null;
/** The main window's language when it opened Pascal: our panels there speak it. */
let pascalLanguage: 'en' | 'ar' = 'en';
/** Diagnostics' 3D speed test: Pascal's window only draws the handed-over shop and measures its frames. */
let pascalSpeedTest = false;

/** The project file open in the window, once it was opened or saved. */
let currentPath: string | null = null;
/** Set once the renderer said closing is fine, or when the app quits. */
let closeConfirmed = false;

/** Only our own page may call: anything else (a future frame, a devtools page) is refused. */
function fromOurPage(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return event.senderFrame?.url.startsWith('file://') === true;
}

/** The project's name, for the default file name, when the text is a valid project. */
function projectName(text: string): string | null {
  try {
    const parsed = parseDesignDocument(JSON.parse(text.startsWith('﻿') ? text.slice(1) : text));
    return parsed.ok ? parsed.document.name : null;
  } catch {
    return null;
  }
}

async function openProject(window: BrowserWindow): Promise<OpenResult> {
  const choice = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: PROJECT_FILTERS });
  const path = choice.filePaths[0];
  if (choice.canceled || path === undefined) return { status: 'cancelled' };
  const read = await readProjectFile(path);
  if (!read.ok) return { status: 'failed', code: read.code, fileName: basename(path), message: read.message };
  // Only a real project becomes the current file, so "Save" can never overwrite a file that was refused.
  if (projectName(read.text) !== null) currentPath = path;
  return { status: 'opened', fileName: basename(path), text: read.text };
}

async function openScan(window: BrowserWindow): Promise<OpenResult> {
  const choice = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: SCAN_FILTERS });
  const path = choice.filePaths[0];
  if (choice.canceled || path === undefined) return { status: 'cancelled' };
  const read = await readProjectFile(path);
  return read.ok ? { status: 'opened', fileName: basename(path), text: read.text } : { status: 'failed', code: read.code, fileName: basename(path), message: read.message };
}

async function saveProject(window: BrowserWindow, request: SaveRequest): Promise<SaveResult> {
  let path = request.mode === 'save' ? currentPath : null;
  if (path === null) {
    const name = (projectName(request.text) ?? 'Project').replace(NOT_IN_FILE_NAMES, '-');
    const choice = await dialog.showSaveDialog(window, { defaultPath: `${name}.json`, filters: PROJECT_FILTERS });
    if (choice.canceled || choice.filePath === undefined || choice.filePath === '') return { status: 'cancelled' };
    path = choice.filePath;
  }
  const written = await writeProjectFile(path, request.text);
  if (!written.ok) return { status: 'failed', code: written.code, fileName: basename(path), message: written.message };
  currentPath = path;
  return { status: 'saved', fileName: basename(path) };
}

function isSaveRequest(value: unknown): value is SaveRequest {
  if (typeof value !== 'object' || value === null) return false;
  const { text, mode } = value as Record<string, unknown>;
  return typeof text === 'string' && text.length <= MAX_PROJECT_TEXT && (mode === 'save' || mode === 'save-as');
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'View-3D',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  // The renderer decides: it asks "Close without saving?" when there are unsaved changes.
  window.on('close', (event) => {
    if (closeConfirmed) return;
    event.preventDefault();
    window.webContents.send('window:close-requested');
  });
  // Pascal's window belongs to this one: it goes when the app window goes.
  window.on('closed', () => pascalWindow?.close());
  void window.loadFile(RENDERER_HTML);
}

/** Pascal's editor: as locked down as the main window, with only its own two-function bridge. */
function openPascalWindow(): void {
  if (pascalWindow !== null && !pascalWindow.isDestroyed()) {
    // A newly asked project replaces what the window shows.
    void pascalWindow.loadURL(PASCAL_PAGE_URL);
    pascalWindow.focus();
    return;
  }
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'View-3D: Pascal editor (preview)',
    webPreferences: { preload: PASCAL_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.on('closed', () => {
    pascalWindow = null;
  });
  pascalWindow = window;
  void window.loadURL(PASCAL_PAGE_URL);
}

ipcMain.handle('project:open', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!fromOurPage(event) || window === null) throw new Error('project:open: refused');
  return openProject(window);
});
ipcMain.handle('scan:open', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!fromOurPage(event) || window === null) throw new Error('scan:open: refused');
  return openScan(window);
});
ipcMain.handle('project:save', (event, request: unknown) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!fromOurPage(event) || window === null || !isSaveRequest(request)) throw new Error('project:save: refused');
  return saveProject(window, request);
});
ipcMain.handle('catalog:load', (event) => {
  if (!fromOurPage(event)) throw new Error('catalog:load: refused');
  return loadCatalogFile(app.getPath('userData'));
});
ipcMain.handle('catalog:save', (event, text: unknown) => {
  if (!fromOurPage(event) || typeof text !== 'string' || text.length > MAX_PROJECT_TEXT) throw new Error('catalog:save: refused');
  return saveCatalogFile(app.getPath('userData'), text);
});
ipcMain.on('pascal:open', (event, text: unknown, language: unknown, mode: unknown) => {
  if (!fromOurPage(event)) return;
  pascalLanguage = language === 'ar' ? 'ar' : 'en';
  pascalSpeedTest = mode === 'speed-test';
  pascalProject = typeof text === 'string' && text.length <= MAX_PROJECT_TEXT ? text : null;
  openPascalWindow();
});
/** Only Pascal's own window may ask for its project or save its scene. */
const fromPascal = (event: IpcMainInvokeEvent): boolean => pascalWindow !== null && !pascalWindow.isDestroyed() && event.sender === pascalWindow.webContents;
ipcMain.handle('pascal:project', (event) => {
  if (!fromPascal(event) || pascalProject === null) return { status: 'none', language: pascalLanguage };
  return { status: 'project', text: pascalProject, language: pascalLanguage, ...(pascalSpeedTest ? { speedTest: true } : {}) };
});
/**
 * The quote sheet as a PDF (plan step 5): the page's HTML is printed by Chromium (so Arabic is shaped) in a
 * hidden window with no script, no bridge and the same offline rules, then saved where the owner chooses.
 */
ipcMain.handle('pascal:quote-pdf', async (event, html: unknown) => {
  if (!fromPascal(event) || typeof html !== 'string' || html.length > MAX_PROJECT_TEXT) return { status: 'cancelled' };
  const sheet = new BrowserWindow({ show: false, webPreferences: { javascript: false, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  try {
    await sheet.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await sheet.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
    const choice = await dialog.showSaveDialog(pascalWindow!, { defaultPath: 'Quote.pdf', filters: PDF_FILTERS });
    if (choice.canceled || choice.filePath === undefined || choice.filePath === '') return { status: 'cancelled' };
    const written = await writeBinaryFile(choice.filePath, pdf);
    return written.ok ? { status: 'saved', fileName: basename(choice.filePath) } : { status: 'failed', code: written.code, fileName: basename(choice.filePath), message: written.message };
  } finally {
    sheet.destroy();
  }
});
ipcMain.handle('pascal:catalog', (event) => {
  if (!fromPascal(event)) throw new Error('pascal:catalog: refused');
  return loadCatalogFile(app.getPath('userData'));
});
ipcMain.handle('pascal:save', async (event, text: unknown) => {
  if (!fromPascal(event) || typeof text !== 'string' || text.length > MAX_PROJECT_TEXT) return { status: 'cancelled' };
  const saved = await saveProject(pascalWindow!, { text, mode: 'save-as' });
  if (saved.status === 'saved') pascalProject = text;
  return saved;
});
ipcMain.on('window:close', (event) => {
  if (!fromOurPage(event)) return;
  closeConfirmed = true;
  BrowserWindow.fromWebContents(event.sender)?.close();
});

// Quitting (system shutdown, or the test runner) does not ask; closing the window does.
app.on('before-quit', () => {
  closeConfirmed = true;
});

void app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  // One listener only (Electron keeps the last): remote requests and files outside the page's folder are refused.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => callback({ cancel: !allowedRequest(details.url) }));
  // Pascal's exports (floor-plan PDF, model files, screenshots) are browser downloads of blob URLs: each one asks
  // where to save with the native dialog; cancelling it cancels the download. Nothing is saved without asking.
  session.defaultSession.on('will-download', (_event, item, contents) => {
    const owner = BrowserWindow.fromWebContents(contents);
    const options = { defaultPath: item.getFilename() };
    const path = owner === null ? dialog.showSaveDialogSync(options) : dialog.showSaveDialogSync(owner, options);
    if (!path) return item.cancel();
    item.setSavePath(path);
  });
  // view3d://app/<path> serves only files inside the page's folder; anything else is "not found".
  protocol.handle(PASCAL_SCHEME, async (request) => {
    const file = pascalFilePath(request.url, RENDERER_DIR);
    if (file === null) return new Response('Not found', { status: 404 });
    try {
      return await net.fetch(pathToFileURL(file).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  // No menu: the default one would reload the page or quit without asking, and opens developer tools.
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => app.quit());
