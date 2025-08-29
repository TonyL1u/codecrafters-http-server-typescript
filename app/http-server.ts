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

	#listenerMap: Record<
		HttpMethod,
		Record<
			string,
			{
				listener: HttpListener | undefined;
				middlewares?: HttpServerMiddleware[];
			}
		>
	> = {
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
			const listener = this.#getActualListener(method as HttpMethod, url);
			if (listener?.listener) {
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

				listener.listener.call(null, incomingMessage, {
					writeHead,
					end: (body?: BodyInit) => {
						responseBody = body;
						[
							...this.#middlewares,
							...(listener.middlewares || [])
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
						this.socket.write(
							`${httpVersion} ${responseStatus} ${HttpStatus[responseStatus]}\r\n`
						);
						// write headers
						this.socket.write(
							`${Object.entries(responseHeaders).reduce(
								(pre, [key, value]) => {
									return `${key}: ${value}\r\n${pre}`;
								},
								''
							)}\r\n`
						);
						// write body
						this.socket.write(responseBody || '');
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

	get(
		url: string,
		listener: HttpListener,
		options?: { middlewares?: HttpServerMiddleware[] }
	) {
		this.#listenerMap.GET[url] = {
			listener,
			middlewares: options?.middlewares
		};
	}

	post(
		url: string,
		listener: HttpListener,
		options?: { middlewares?: HttpServerMiddleware[] }
	) {
		this.#listenerMap.POST[url] = {
			listener,
			middlewares: options?.middlewares
		};
	}

	use(plugin: HttpServerMiddleware) {
		this.#middlewares.push(plugin);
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
