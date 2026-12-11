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

interface ImportMembersRequestBody {
  message?: string;
  images?: IncomingImage[];
}

interface ExtractedMember {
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

  app.post('/api/import-members', async (req, res) => {
    try {
      const body = (req.body || {}) as ImportMembersRequestBody;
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

      if (!message && images.length === 0) {
        return res.status(400).json({
          error: 'Provide a message with member names or upload at least one roster image.',
        });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const img of images) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }

      const instructionText = message
        ? `Extract every basketball player/member name (and their member code/number ONLY if explicitly provided next to their name) from the attached images and this message:\n\n${message}`
        : 'Extract every basketball player/member name (and their member code/number ONLY if explicitly provided next to their name) from the attached roster image(s).';

      parts.push({ text: instructionText });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You extract member rosters for Attack Basketball. Return every distinct person name visible in the text message or images. Only include a code field if a member ID or code number is explicitly shown alongside that person; otherwise omit code or leave it empty. Never invent names.',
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
                    name: {
                      type: Type.STRING,
                      description: 'Full name of the member.',
                    },
                    code: {
                      type: Type.STRING,
                      description: 'Optional explicit member code if listed.',
                    },
                  },
                  required: ['name'],
                },
              },
            },
            required: ['members'],
          },
        },
      });

      const rawText = (response.text ?? '{"members":[]}').trim();
      const parsed = JSON.parse(rawText) as { members?: ExtractedMember[] };
      const cleanedMembers: ExtractedMember[] = (Array.isArray(parsed.members) ? parsed.members : [])
        .map((m) => ({
          name: typeof m.name === 'string' ? m.name.replace(/\s+/g, ' ').trim() : '',
          code: typeof m.code === 'string' ? m.code.trim() : undefined,
        }))
        .filter((m) => m.name.length > 0);

      return res.json({ members: cleanedMembers });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to extract members from import input.';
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
