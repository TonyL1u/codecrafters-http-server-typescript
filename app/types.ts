export enum HttpMethod {
	GET = 'GET',
	POST = 'POST'
}

export enum HttpStatus {
	OK = 200,
	Created = 201,
	'Not Found' = 404
}

export type HeaderInit = Record<string, string | undefined>;

export type BodyInit = string | Buffer;

export interface HttpIncomingMessage {
	url: string;
	rawUrl: string;
	method: HttpMethod;
	headers: HeaderInit;
	body?: string;
	query: Record<string, string>;
}

export interface HttpServerResponse {
	writeHead(status: HttpStatus): void;
	writeHead(status: HeaderInit): void;
	writeHead(status: HttpStatus, headers: HeaderInit): void;
	writeHead(key: string, value: string): void;
	end(): void;
	end(buffer: Buffer): void;
	end(str: string): void;
}

export type HttpServerMiddleware = (
	req: Readonly<HttpIncomingMessage>,
	res: Omit<HttpServerResponse, 'end'> & {
		body?: BodyInit;
		next: (body?: BodyInit) => void;
	}
) => void;

export type HttpListener = (
	req: Readonly<HttpIncomingMessage>,
	res: HttpServerResponse
) => void;

export interface ListenerOptions {
	middlewares?: HttpServerMiddleware[];
	persistent?: boolean;
}
