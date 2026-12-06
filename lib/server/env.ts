import "server-only";

export class MissingEnvError extends Error {
  constructor(public readonly variable: string) {
    super(`${variable} is not set. Add it to .env.local (see .env.example) and restart the dev server.`);
    this.name = "MissingEnvError";
  }
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new MissingEnvError(name);
  return value;
}

export const env = {
  tmdbKey: () => required("TMDB_API_KEY"),
  geminiKey: () => required("GEMINI_API_KEY"),
};
