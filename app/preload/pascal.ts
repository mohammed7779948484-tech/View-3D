/** The Pascal window's narrow bridge: four functions, no Node and no raw ipcRenderer (plan step 4). */
import { contextBridge, ipcRenderer } from 'electron';
import type { PascalBridge } from '../shared/project-api';

const bridge: PascalBridge = {
  loadCatalog: () => ipcRenderer.invoke('pascal:catalog'),
  loadProject: () => ipcRenderer.invoke('pascal:project'),
  saveScene: (text: string) => ipcRenderer.invoke('pascal:save', text),
  saveQuotePdf: (html: string) => ipcRenderer.invoke('pascal:quote-pdf', html),
};

contextBridge.exposeInMainWorld('view3dPascal', bridge);
