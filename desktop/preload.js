const { contextBridge, ipcRenderer } = require('electron');

// Marca explícita inmutable de entorno widget nativo de escritorio
contextBridge.exposeInMainWorld('IS_DESKTOP_WIDGET', true);

// Exposición segura del puente IPC en window.desktopWidget
contextBridge.exposeInMainWorld('desktopWidget', {
  expand: () => ipcRenderer.send('widget-expand'),
  collapse: () => ipcRenderer.send('widget-collapse'),
  close: () => ipcRenderer.send('widget-close'),
  isNative: true
});

// Heartbeat único y liviano de coexistencia exclusiva con cleanup determinista (REQ-PERF-COCKPIT-F2)
try {
  const channel = new BroadcastChannel('pmo_hud_bus');
  const heartbeatTimer = setInterval(() => {
    try {
      channel.postMessage({ type: 'DESKTOP_WIDGET_ALIVE', timestamp: Date.now() });
    } catch {
      // Ignorar si el canal fue cerrado
    }
  }, 2000);

  window.addEventListener('beforeunload', () => {
    clearInterval(heartbeatTimer);
    try {
      channel.close();
    } catch {
      // Ignorar al cerrar ventana
    }
  });
} catch {
  // Ignorar si BroadcastChannel no está instanciado en este contexto
}
