// Ouve o áudio e vê a fotografia que o cliente manda, para a IA poder responder ao conteúdo.
import { toFile } from "openai";

const groq = () => /groq/.test(process.env.OPENAI_BASE_URL || "");

export async function understandMedia(openai, type, buffer, mime) {
  if (type === "audio") {
    const ext = mime.includes("mp4") ? "m4a" : mime.includes("mpeg") ? "mp3" : mime.includes("webm") ? "webm" : "ogg";
    const { text } = await openai.audio.transcriptions.create({
      file: await toFile(buffer, `audio.${ext}`, { type: mime.split(";")[0] }),
      model: process.env.AI_AUDIO_MODEL || (groq() ? "whisper-large-v3-turbo" : "whisper-1"),
      language: "pt"
    });
    return text.trim();
  }

  const response = await openai.chat.completions.create({
    model: process.env.AI_VISION_MODEL || (groq() ? "qwen/qwen3.8-27b" : "gpt-4.1-mini"),
    ...(groq() && !process.env.AI_VISION_MODEL ? { reasoning_effort: "none" } : {}),
    messages: [{
      role: "user",
      content: [
        { type: "text", text: "Descreve em uma ou duas frases, em português de Portugal, o que um cliente enviou a um salão ou estúdio de piercing. Só o que se vê. Não faças diagnósticos." },
        { type: "image_url", image_url: { url: `data:${mime};base64,${buffer.toString("base64")}` } }
      ]
    }]
  });
  return response.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
