import * as fs from 'node:fs';
import * as path from 'node:path';
import * as net from 'node:net';

import { Glob } from 'bun';

const args = process.argv.slice(2);

enum HttpMethod {
	GET = 'GET',
	POST = 'POST'
}

enum HttpStatus {
	OK = 200,
	'Not Found' = 404
}

type HeaderInit = Record<string, string | number>;

interface HttpIncomingMessage {
	method: HttpMethod;
	headers: HeaderInit;
	rawUrl: string;
	url: string;
	query: Record<string, string>;
}

interface HttpServerResponse {
	writeHead(status: HttpStatus): void;
	writeHead(status: HeaderInit): void;
	writeHead(status: HttpStatus, headers: HeaderInit): void;
	end(): void;
	// end(buffer: Buffer): void;
	end(str: string): void;
}

class HttpServer {
	#getListenerMap: Record<
		string,
		| ((req: HttpIncomingMessage, res: HttpServerResponse) => void)
		| undefined
	> = {};

	constructor(private socket: net.Socket) {
		socket.on('close', () => {
			socket.end();
		});

		this.socket.on('data', (data) => {
			const [request, ...headersAndBody] = data.toString().split('\r\n');
			const headers = headersAndBody.slice(0, -2);
			const [method, target, httpVersion] = request.split(' ');
			const [url, query] = target.split('?');
			const incomingMessage = {
				method,
				headers: headers.reduce((pre, cur) => {
					const [key, value] = cur.split(': ');

					return { ...pre, [key]: value };
				}, {}),
				rawUrl: target,
				url,
				query: query
					? query.split('&').reduce((pre, cur) => {
							const [key, value] = cur.split('=');

							return { ...pre, [key]: value };
					  }, {})
					: {}
			} as HttpIncomingMessage;

			let responseStatus = HttpStatus.OK;
			let responseHeaders: HeaderInit = {};
			switch (method) {
				case HttpMethod.GET:
					const matchedUrl =
						Object.keys(this.#getListenerMap).find((key) => {
							// support for glob syntax url
							const glob = new Glob(key);

							return glob.match(url);
						}) || url;
					const listener = this.#getListenerMap[matchedUrl];

					if (listener) {
						listener.call(null, incomingMessage, {
							writeHead: (...args: any[]) => {
								let statusOrHeaders: HttpStatus | HeaderInit,
									headers: HeaderInit;
								if (args.length === 1) {
									[statusOrHeaders] = args;
									if (typeof statusOrHeaders === 'number') {
										responseStatus = statusOrHeaders;
									} else {
										responseHeaders = statusOrHeaders;
									}
								} else if (args.length === 2) {
									[statusOrHeaders, headers] = args;
									responseStatus =
										statusOrHeaders as HttpStatus;
									responseHeaders = headers;
								}
							},
							end: (body?: string) => {
								const statusLine = `${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}`;
								const headersLine = Object.entries(
									responseHeaders
								).reduce((pre, [key, value]) => {
									return `${key}: ${value}\r\n${pre}`;
								}, '');
								const bodyLine = body || '';
								const fullResponse = [
									statusLine,
									headersLine,
									bodyLine
								].join('\r\n');

								this.socket.write(fullResponse);
								this.socket.end();
							}
						});
					} else {
						responseStatus = HttpStatus['Not Found'];
						this.socket.write(
							`${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}\r\n\r\n`
						);
						this.socket.end();
					}

					break;
				case HttpMethod.POST:
				default:
					this.socket.end();
			}
		});
	}

	get(
		url: string,
		listener: (req: HttpIncomingMessage, res: HttpServerResponse) => void
	) {
		this.#getListenerMap[url] = listener;
	}
}

// You can use print statements as follows for debugging, they'll be visible when running tests.
console.log('Logs from your program will appear here!');

// Uncomment this to pass the first stage
const server = net.createServer((socket) => {
	const httpServer = new HttpServer(socket);

	httpServer.get('/', (_, res) => {
		res.end();
	});

	httpServer.get('/echo/**', (req, res) => {
		const str = req.url.split('/echo/')[1];
		res.writeHead({
			'Content-Type': 'text/plain',
			'Content-Length': str.length
		});
		res.end(str);
	});

	httpServer.get('/user-agent', (req, res) => {
		const { headers } = req;
		const ua = headers['User-Agent'] as string;
		res.writeHead({
			'Content-Type': 'text/plain',
			'Content-Length': ua.length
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
				'Content-Length': content.length
			});
			res.end(content);
		}
	});
});

server.listen(4221, 'localhost');
