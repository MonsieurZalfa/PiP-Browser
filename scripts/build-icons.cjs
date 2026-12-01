const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');
const assets = path.join(root, 'assets');
const profile = path.join(root, '.runtime', 'icon-build-profile');
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];

function windowsIcon(frames) {
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  for (const [index, { size, png }] of frames.entries()) {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = size % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...frames.map(frame => frame.png)]);
}

fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(assets, 'icon.svg')).toString('base64');
  const source = 'data:image/svg+xml;base64,' + svg;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:">');
  const images = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(source)};
    await image.decode();
    return ${JSON.stringify(sizes)}.map(size => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      canvas.getContext('2d').drawImage(image, 0, 0, size, size);
      return canvas.toDataURL('image/png').split(',')[1];
    });
  })()`);
  const frames = sizes.map((size, index) => ({ size, png: Buffer.from(images[index], 'base64') }));
  const png = size => frames.find(frame => frame.size === size).png;
  fs.writeFileSync(path.join(assets, 'icon.png'), png(512));
  fs.writeFileSync(path.join(assets, 'tray.png'), png(32));
  fs.writeFileSync(path.join(assets, 'icon.ico'), windowsIcon(frames.filter(frame => frame.size <= 256)));
  console.log('Icônes générées depuis assets/icon.svg.');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
