import fs from 'fs';
fetch('https://sonicmusic.ma1.gameuniverse.top/api/openapi/json/latest').then(r => r.text()).then(t => fs.writeFileSync('openapi-v3.8.0.json', t));
