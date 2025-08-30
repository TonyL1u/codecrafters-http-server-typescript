import * as net from 'node:net';
import { Glob } from 'bun';

import {
	HttpMethod,
	HttpStatus,
	type HeaderInit,
	type BodyInit,
	type HttpIncomingMessage,
	type HttpServerMiddleware,
	type HttpListener,
	type ListenerOptions
} from './types';

export class HttpServer {
	static AVAILABLE_COMPRESS_ALGO = ['gzip'];

	#server: net.Server;
	#listenerMap: Record<
		HttpMethod,
		Record<
			string,
			{
				listener: HttpListener | undefined;
				options?: ListenerOptions;
			}
		>
	> = {
		[HttpMethod.GET]: {},
		[HttpMethod.POST]: {}
	};
	#middlewares: HttpServerMiddleware[] = [];

	constructor() {
		this.#server = net.createServer((socket) => {
			socket.on('close', () => {
				socket.end();
			});

			socket.on('data', (data) => {
				const [request, ...headersAndBody] = data
					.toString()
					.split('\r\n');
				const requestHeaders = headersAndBody.slice(0, -2);
				const requestBody = headersAndBody.at(-1);
				const [method, target, httpVersion] = request.split(' ');
				const [url, query] = target.split('?');

				let responseStatus = HttpStatus.OK;
				let responseHeaders: HeaderInit = {};
				let responseBody: BodyInit | undefined;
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
				const listener = this.#getActualListener(
					method as HttpMethod,
					url
				);
				if (listener?.listener) {
					const writeHead = (...args: any[]) => {
						let statusOrHeaders: HttpStatus | HeaderInit | string,
							headers: HeaderInit | string;
						if (args.length === 1) {
							[statusOrHeaders] = args;
							if (typeof statusOrHeaders === 'number') {
								responseStatus = statusOrHeaders;
							} else {
								responseHeaders = {
									...responseHeaders,
									...(statusOrHeaders as HeaderInit)
								};
							}
						} else if (args.length === 2) {
							[statusOrHeaders, headers] = args;
							if (
								typeof statusOrHeaders === 'string' &&
								typeof headers === 'string'
							) {
								responseHeaders = {
									...responseHeaders,
									[statusOrHeaders]: headers
								};
							} else {
								responseStatus = statusOrHeaders as HttpStatus;
								responseHeaders = {
									...responseHeaders,
									...(headers as HeaderInit)
								};
							}
						}
					};

					listener.listener.call(null, incomingMessage, {
						writeHead,
						end: (body?: BodyInit) => {
							responseBody = body;
							const { middlewares, persistent = false } =
								listener.options || {};
							[
								...this.#middlewares,
								...(middlewares || [])
							].forEach((middleware) => {
								middleware.call(null, incomingMessage, {
									writeHead,
									body: responseBody,
									next: (nextBody = responseBody) => {
										responseBody = nextBody;
									}
								});
							});
							// write status
							socket.write(
								`${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}\r\n`
							);
							// write headers
							socket.write(
								`${Object.entries(responseHeaders).reduce(
									(pre, [key, value]) => {
										return `${key}: ${value}\r\n${pre}`;
									},
									''
								)}\r\n`
							);
							// write body
							socket.write(responseBody || '');
							if (
								!persistent ||
								incomingMessage.headers['Connection'] ===
									'Close'
							) {
								socket.end();
							}
						}
					});
				} else {
					responseStatus = HttpStatus['Not Found'];
					socket.write(
						`${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}\r\n\r\n`
					);
					socket.end();
				}
			});
		});
	}

	get(url: string, listener: HttpListener, options?: ListenerOptions) {
		this.#listenerMap.GET[url] = { listener, options };
	}

	post(url: string, listener: HttpListener, options?: ListenerOptions) {
		this.#listenerMap.POST[url] = { listener, options };
	}

	use(plugin: HttpServerMiddleware) {
		this.#middlewares.push(plugin);
	}

	listen(port: number, host: string) {
		this.#server.listen(port, host);
	}

	#getActualListener(method: HttpMethod, url: string) {
		const listeners = this.#listenerMap[method];
		if (!listeners) return;

		const matchedUrl =
			Object.keys(listeners).find((key) => {
				// support for glob syntax url
				const glob = new Glob(key);

				return glob.match(url);
			}) || url;

		return listeners[matchedUrl];
	}
}
