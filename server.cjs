// Serve only the built app, including when mounted at a project subpath.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const types = { 'index.html': 'text/html; charset=utf-8', 'segment.js': 'text/javascript; charset=utf-8' };
const port = Number(process.env.PORT || 4173);
const server = http.createServer((req, res) => {
  const match = /^\/(?:peel\/)?(index\.html|segment\.js)?$/.exec(req.url.split('?')[0]);
  if (!match || !['HEAD', 'GET'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  const file = match[1] || 'index.html';
  const src = fs.createReadStream(path.join(__dirname, 'docs', file));
  src.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end('Run npm run build first.');
  });
  src.on('open', () => {
    res.writeHead(200, {
      'Content-Type': types[file], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache'
    });
    src.pipe(res);
  });
});
server.listen(port, '127.0.0.1', () => console.log('Peel is available at http://127.0.0.1:' + port));
