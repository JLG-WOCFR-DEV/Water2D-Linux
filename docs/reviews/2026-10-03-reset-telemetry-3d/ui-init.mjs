async page => {
  await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.addInitScript(() => {
    window.__rt3UI = { pageErrors: [], gpuErrors: [], devices: [], states: [] };
    window.addEventListener('error', event => window.__rt3UI.pageErrors.push(String(event.error?.stack || event.message)));
    window.addEventListener('unhandledrejection', event => window.__rt3UI.pageErrors.push(String(event.reason?.stack || event.reason)));
    const requestAdapter = navigator.gpu.requestAdapter.bind(navigator.gpu);
    navigator.gpu.requestAdapter = async (...args) => {
      const adapter = await requestAdapter(...args);
      if (!adapter) return adapter;
      const requestDevice = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async (...deviceArgs) => {
        const device = await requestDevice(...deviceArgs);
        window.__rt3UI.devices.push({ vendor: adapter.info?.vendor, architecture: adapter.info?.architecture,
          description: adapter.info?.description, descriptor: deviceArgs[0] });
        device.addEventListener('uncapturederror', event => window.__rt3UI.gpuErrors.push(event.error.message));
        return device;
      };
      return adapter;
    };
  });
  console.log(JSON.stringify({ initInstalled: true, browserVersion: page.context().browser()?.version() }));
};
