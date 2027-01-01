declare module "*.txt?raw" {
  const text: string;
  export default text;
}

declare module "*.bytes?url" {
  const address: string;
  export default address;
}
