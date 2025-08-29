import * as zlib from 'node:zlib';

import { HttpServer } from '../http-server';
import { type HttpServerMiddleware } from '../types';

export const gzip: HttpServerMiddleware = (req, res) => {
	const { headers } = req;
	const { body, next } = res;
	const acceptEncoding = headers['Accept-Encoding']
		?.split(',')
		.map((encoding) => encoding.trim());
	const availableEncoding = HttpServer.AVAILABLE_COMPRESS_ALGO.find((algo) =>
		acceptEncoding?.includes(algo)
	);

	if (availableEncoding) {
		res.writeHead({ 'Content-Encoding': availableEncoding });
		if (body) {
			const compressed = zlib.gzipSync(body);
			res.writeHead({ 'Content-Length': `${compressed.length}` });
			next(compressed);

			return;
		}
	}

	next();
};
