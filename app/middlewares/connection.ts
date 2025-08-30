import { type HttpServerMiddleware } from '../types';

export const connection: HttpServerMiddleware = (req, res) => {
	const { headers } = req;
	if (headers.Connection === 'close') {
		res.writeHead('Connection', 'close');
	}

	res.next();
};
