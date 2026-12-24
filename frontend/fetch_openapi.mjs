import fs from 'fs';

const origin = new URL(process.argv[2]);
fetch(new URL('/api/openapi/json/latest', origin)).then(r => r.text()).then(t => fs.writeFileSync('openapi-v3.8.0.json', t));
