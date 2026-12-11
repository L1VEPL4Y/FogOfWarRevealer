import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter(),
		typescript: {
			// Type-check the custom Node server too.
			config: (tsconfig) => {
				tsconfig.include.push('../server/**/*.ts');
			}
		}
	}
};

export default config;
