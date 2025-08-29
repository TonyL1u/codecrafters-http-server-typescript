import * as net from 'node:net';
import { Glob } from 'bun';

import {
	HttpMethod,
	HttpStatus,
	type HeaderInit,
	type BodyInit,
	type HttpIncomingMessage,
	type HttpServerMiddleware,
	type HttpListener
} from './types';

export class HttpServer {
	static AVAILABLE_COMPRESS_ALGO = ['gzip'];

	#listenerMap: Record<HttpMethod, Record<string, HttpListener | undefined>> =
		{
			[HttpMethod.GET]: {},
			[HttpMethod.POST]: {}
		};
	#middlewares: HttpServerMiddleware[] = [];

	constructor(private socket: net.Socket) {
		socket.on('close', () => {
			socket.end();
		});

		this.socket.on('data', (data) => {
			const [request, ...headersAndBody] = data.toString().split('\r\n');
			const requestHeaders = headersAndBody.slice(0, -2);
			const requestBody = headersAndBody.at(-1);
			const [method, target, httpVersion] = request.split(' ');
			const [url, query] = target.split('?');
			const incomingMessage = {
				url,
				rawUrl: target,
				method,
				headers: requestHeaders.reduce((pre, cur) => {
					const [key, value] = cur.split(': ');

					return { ...pre, [key]: value };
				}, {}),
				body: requestBody,
				query: query
					? query.split('&').reduce((pre, cur) => {
							const [key, value] = cur.split('=');

							return { ...pre, [key]: value };
					  }, {})
					: {}
			} as Readonly<HttpIncomingMessage>;

			let responseStatus = HttpStatus.OK;
			let responseHeaders: HeaderInit = {};
			let responseBody: BodyInit | undefined;
			// support for glob syntax url
			const listener = this.#getActualListener(method as HttpMethod, url);
			if (listener) {
				const writeHead = (...args: any[]) => {
					let statusOrHeaders: HttpStatus | HeaderInit,
						headers: HeaderInit;
					if (args.length === 1) {
						[statusOrHeaders] = args;
						if (typeof statusOrHeaders === 'number') {
							responseStatus = statusOrHeaders;
						} else {
							responseHeaders = {
								...responseHeaders,
								...statusOrHeaders
							};
						}
					} else if (args.length === 2) {
						[statusOrHeaders, headers] = args;
						responseStatus = statusOrHeaders as HttpStatus;
						responseHeaders = {
							...responseHeaders,
							...headers
						};
					}
				};

				listener.call(null, incomingMessage, {
					writeHead,
					end: (body?: BodyInit) => {
						responseBody = body;
						this.#middlewares.forEach((middleware) => {
							middleware.call(null, incomingMessage, {
								writeHead,
								body: responseBody,
								next: (nextBody = responseBody) => {
									responseBody = nextBody;
								}
							});
						});

						const statusLine = `${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}`;
						const headersLine = Object.entries(
							responseHeaders
						).reduce((pre, [key, value]) => {
							return `${key}: ${value}\r\n${pre}`;
						}, '');
						const bodyLine = responseBody || '';
						const fullResponse = Buffer.from(
							[statusLine, headersLine, bodyLine].join('\r\n')
						);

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
		});
	}

	get(url: string, listener: HttpListener) {
		this.#listenerMap.GET[url] = listener;
	}

	post(url: string, listener: HttpListener) {
		this.#listenerMap.POST[url] = listener;
	}

	use(plugin: HttpServerMiddleware) {
		this.#middlewares.push(plugin);
	}

	#getActualListener(method: HttpMethod, url: string) {
		const listeners = this.#listenerMap[method];
		if (!listeners) return;

		const matchedUrl =
			Object.keys(listeners).find((key) => {
				const glob = new Glob(key);

				return glob.match(url);
			}) || url;

		return listeners[matchedUrl];
	}
}
