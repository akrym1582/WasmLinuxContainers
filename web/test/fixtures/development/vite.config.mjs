import react from "@vitejs/plugin-react";
const services = JSON.parse(process.env.WLC_COMPOSE_HOSTS ?? "{}");
export default {
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: "http://" + (services.api ?? "api") + ":5000",
      },
    },
  },
};
