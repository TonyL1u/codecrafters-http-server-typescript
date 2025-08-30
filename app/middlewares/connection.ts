import { type HttpServerMiddleware } from '../types';

export const connection: HttpServerMiddleware = (req, res) => {
	const { headers } = req;
	if (headers.Connection === 'Close') {
		res.writeHead('Connection', 'Close');
	}

	res.next();
};
