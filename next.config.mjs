/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // react-pdf(pdf.js)가 선택적으로 참조하는 node-canvas 비활성화
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
