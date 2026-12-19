const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',webmanifest:'application/manifest+json',png:'image/png',jpg:'image/jpeg'};
http.createServer((req,res)=>{
 let file=req.url.split('?')[0].slice(1)||'index.html';
 if(!/^[a-z0-9.-]+$/.test(file)||!Object.hasOwn(types,file.split('.').pop()))return res.writeHead(404).end();
 fs.readFile(path.join(__dirname,file),(err,data)=>err?res.writeHead(404).end():res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-cache'}).end(data));
}).listen(4275,'127.0.0.1',()=>console.log('http://127.0.0.1:4275'));

