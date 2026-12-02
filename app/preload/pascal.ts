/** The Pascal window's narrow bridge: two functions, no Node and no raw ipcRenderer (plan step 4). */
import { contextBridge, ipcRenderer } from 'electron';
import type { PascalBridge } from '../shared/project-api';

const bridge: PascalBridge = {
  loadProject: () => ipcRenderer.invoke('pascal:project'),
  saveScene: (text: string) => ipcRenderer.invoke('pascal:save', text),
};

contextBridge.exposeInMainWorld('view3dPascal', bridge);
