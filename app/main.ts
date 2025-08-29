import * as fs from 'node:fs';
import * as path from 'node:path';
import * as net from 'node:net';

import { HttpServer } from './http-server';
import { HttpStatus } from './types';
import { gzip } from './middlewares/gzip';

const args = process.argv.slice(2);

// You can use print statements as follows for debugging, they'll be visible when running tests.
console.log('Logs from your program will appear here!');

// Uncomment this to pass the first stage
const server = net.createServer((socket) => {
	const httpServer = new HttpServer(socket);

	httpServer.get('/', (_, res) => {
		res.end();
	});

	httpServer.get(
		'/echo/**',
		(req, res) => {
			const { url } = req;
			const str = url.split('/echo/')[1];
			res.writeHead({
				'Content-Type': 'text/plain',
				'Content-Length': `${str.length}`
			});
			res.end(str);
		},
		{ middlewares: [gzip] }
	);

	httpServer.get('/user-agent', (req, res) => {
		const { headers } = req;
		const ua = headers['User-Agent']!;
		res.writeHead({
			'Content-Type': 'text/plain',
			'Content-Length': `${ua.length}`
		});
		res.end(ua);
	});

	httpServer.get('/files/**', (req, res) => {
		const { url } = req;
		const [_, directory] = args;
		const fileName = url.split('/files/')[1];
		const filePath = path.resolve(directory, fileName);

		if (!fs.existsSync(filePath)) {
			res.writeHead(HttpStatus['Not Found']);
			res.end();
		} else {
			const content = fs.readFileSync(filePath, 'utf-8');
			res.writeHead({
				'Content-Type': 'application/octet-stream',
				'Content-Length': `${content.length}`
			});
			res.end(content);
		}
	});

	httpServer.post('/files/**', (req, res) => {
		const { url, body } = req;
		const [_, directory] = args;
		const fileName = url.split('/files/')[1];
		const filePath = path.resolve(directory, fileName);

		body && fs.writeFileSync(filePath, body);
		res.writeHead(HttpStatus.Created);
		res.end();
	});
});

server.listen(4221, 'localhost');
