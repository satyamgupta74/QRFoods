require('dotenv').config();
const QR = require('qrcode'), fs = require('fs');
fs.mkdirSync('qrcodes', { recursive: true });
for (let t = 1; t <= +(process.env.TABLES || 10); t++)
  QR.toFile(`qrcodes/table-${t}.png`, `${process.env.BASE_URL}/?table=${t}`, { width: 600 });
