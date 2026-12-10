// Vite "?raw" imports: the file's content as a string, bundled at build time
declare module "*?raw" {
	const content: string;
	export default content;
}
