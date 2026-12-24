import https from 'https';

const origin = new URL(process.argv[2]);

https.get(new URL('/api/openapi/versions', origin), (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => console.log('versions:', res.statusCode, data));
});
https.get(new URL('/api/openapi/json/latest', origin), (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => console.log('json:', res.statusCode, data.substring(0, 100)));
});
