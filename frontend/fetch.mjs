import https from 'https';

https.get('https://sonicmusic.ma1.gameuniverse.top/api/openapi/versions', (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => console.log('versions:', res.statusCode, data));
});
https.get('https://sonicmusic.ma1.gameuniverse.top/api/openapi/json/latest', (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => console.log('json:', res.statusCode, data.substring(0, 100)));
});
