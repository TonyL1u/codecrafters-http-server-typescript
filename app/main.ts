import * as net from 'node:net';

enum HttpMethod {
	GET = 'GET',
	POST = 'POST'
}

enum HttpStatus {
	OK = 200,
	'Not Found' = 404
}

class HttpServer {
	#httpVersion = 'HTTP/1.1';

	constructor(private socket: net.Socket) {}

	setHttpVersion(version: string) {
		this.#httpVersion = version;
	}

	response(status: HttpStatus) {
		this.socket.write(
			`${this.#httpVersion} ${status} ${HttpStatus[status]}\r\n\r\n`
		);
		this.socket.end();
	}
}

// You can use print statements as follows for debugging, they'll be visible when running tests.
console.log('Logs from your program will appear here!');

// Uncomment this to pass the first stage
const server = net.createServer((socket) => {
	const server = new HttpServer(socket);

	socket.on('close', () => {
		socket.end();
	});

	socket.on('data', (data) => {
		const [request] = data.toString().split('\r\n');
		const [method, target, httpVersion] = request.split(' ');

		server.setHttpVersion(httpVersion);
		if (method === HttpMethod.GET) {
			const [path] = target.split('?');

			if (path === '/') {
				server.response(HttpStatus.OK);
				return;
			}
		}

		server.response(HttpStatus['Not Found']);
	});
});

server.listen(4221, 'localhost');
