declare module "*.txt?raw" {
  const text: string;
  export default text;
}

declare module "*.bin?url" {
  const address: string;
  export default address;
}
