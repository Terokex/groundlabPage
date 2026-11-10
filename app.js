const http = require('http');
const port = 3000; // This must match your Nginx proxy_pass port

const server = http.createServer((req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html');
  res.end('<h1>Hello from Node.js!</h1>');
});

server.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
