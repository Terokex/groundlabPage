const http = require('http');
const fs = require('fs');
const path = require('path');

const port = 3000; // This must match your Nginx proxy_pass port

const server = http.createServer((req, res) => {
  const filePath = path.join(__dirname, 'index.html');

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain');
      res.end('Error loading index.html');
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html');
    res.end(content);
  });
});

server.listen(port, () => {
  console.log(`Server running on port ${port}`);
});