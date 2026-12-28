export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const major = Number(process.versions.node.split(".")[0]);
    if (major < 24) {
      console.warn(
        `\n⚠ Node.js ${process.versions.node} is running, but this app needs Node 24 or later. PDF uploads will fail. Switch with: nvm use 24.23.0\n`,
      );
    }
    await import("@/lib/env");
    await import("@/lib/server-env");
  }
}
