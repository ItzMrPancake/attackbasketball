import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface IncomingImage {
  mimeType: string;
  data: string;
}

interface RosterFormatRequestBody {
  mode?: 'import' | 'format';
  message?: string;
  images?: IncomingImage[];
  existingRoster?: Array<{
    id?: string;
    name?: string;
    code?: string;
  }>;
}

interface FormattedMemberOutput {
  id?: string;
  name: string;
  code?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.post('/api/format-roster', async (req, res) => {
    try {
      const body = (req.body || {}) as RosterFormatRequestBody;
      const mode = body.mode === 'format' ? 'format' : 'import';
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      const images = Array.isArray(body.images)
        ? body.images.filter(
            (img) =>
              img &&
              typeof img.mimeType === 'string' &&
              img.mimeType.startsWith('image/') &&
              typeof img.data === 'string' &&
              img.data.length > 0
          )
        : [];
      const existingRoster = Array.isArray(body.existingRoster)
        ? body.existingRoster
            .filter(
              (m) =>
                m &&
                typeof m.name === 'string' &&
                m.name.trim().length > 0 &&
                typeof m.code === 'string' &&
                m.code.trim().length > 0
            )
            .map((m) => ({
              id: typeof m.id === 'string' ? m.id : '',
              name: m.name!.trim(),
              code: m.code!.trim(),
            }))
        : [];

      if (mode === 'import' && !message && images.length === 0) {
        return res.status(400).json({
          error: 'Provide a message with member names or upload at least one roster picture.',
        });
      }

      if (mode === 'format' && existingRoster.length === 0) {
        return res.status(400).json({
          error: 'Add members to the roster before formatting.',
        });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
      }

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (mode === 'format') {
        parts.push({
          text:
            'Cleanly format each member name in this basketball roster (proper Title Case, fix spacing/typos in capitalization like Mc/O\'/hyphenated names, strip stray symbols or numbers inside names). Keep every entry\'s id and code unchanged and sort nothing out:\n\n' +
            JSON.stringify(existingRoster),
        });
      } else {
        for (const img of images) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.data,
            },
          });
        }

        const promptText = message
          ? `Extract and cleanly format every basketball player/member from the attached images and message. Format every full name in proper Title Case (fix messy casing, extra spaces, bullets, or conversational filler), and include a member code ONLY if an explicit code/number is provided for that person:\n\n${message}`
          : 'Extract and cleanly format every basketball player/member from the attached roster image(s). Format every full name in proper Title Case and include a member code ONLY if an explicit code/number is clearly shown next to that person.';

        parts.push({ text: promptText });
      }

      const generateRequest = {
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            mode === 'format'
              ? 'You format Attack Basketball member rosters cleanly. For every entry in the input list, return the exact id and code alongside a cleanly formatted full name in proper Title Case. Never drop members or alter codes.'
              : 'You extract and format Attack Basketball member rosters. Return every distinct person found in the text or images with a cleanly formatted full name in proper Title Case (never ALL CAPS or all lowercase, strip list numbers/bullets/filler words). Only include code if explicitly shown alongside that person; otherwise omit it.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              members: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: {
                      type: Type.STRING,
                      description: 'Existing record ID when formatting an existing roster.',
                    },
                    name: {
                      type: Type.STRING,
                      description: 'Cleanly formatted full name of the member.',
                    },
                    code: {
                      type: Type.STRING,
                      description: 'Member code if explicitly provided or already assigned.',
                    },
                  },
                  required: ['name'],
                },
              },
            },
            required: ['members'],
          },
        },
      };

      let response;
      try {
        response = await ai.models.generateContent(generateRequest);
      } catch (firstErr: unknown) {
        const firstStatus = (firstErr as { status?: number })?.status;
        if (firstStatus === 503 || firstStatus === 429) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          response = await ai.models.generateContent(generateRequest);
        } else {
          throw firstErr;
        }
      }

      const rawText = (response.text ?? '{"members":[]}').trim();
      const parsed = JSON.parse(rawText) as { members?: FormattedMemberOutput[] };
      const cleanedMembers: FormattedMemberOutput[] = (
        Array.isArray(parsed.members) ? parsed.members : []
      )
        .map((m) => ({
          id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : undefined,
          name: typeof m.name === 'string' ? m.name.replace(/\s+/g, ' ').trim() : '',
          code: typeof m.code === 'string' && m.code.trim() ? m.code.trim() : undefined,
        }))
        .filter((m) => m.name.length > 0);

      return res.json({ members: cleanedMembers });
    } catch (err: unknown) {
      let message =
        err instanceof Error ? err.message : 'Failed to format roster with AI.';
      try {
        const maybeJson = JSON.parse(message) as {
          error?: { message?: string };
          message?: string;
        };
        if (maybeJson?.error?.message) {
          message = maybeJson.error.message;
        } else if (maybeJson?.message) {
          message = maybeJson.message;
        }
      } catch {
        // Keep plain string error message
      }
      const statusCode =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
        error: message,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
