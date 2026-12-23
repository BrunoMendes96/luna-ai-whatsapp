// Ouve o áudio e vê a fotografia que o cliente manda, para a IA poder responder ao conteúdo.
import { toFile } from "openai";
import ffmpeg from "fluent-ffmpeg";
import ffmpegPath from "ffmpeg-static";

ffmpeg.setFfmpegPath(ffmpegPath);

// O painel grava em webm (computador) ou mp4 (iPhone); o WhatsApp recebe ogg.
// O formato de entrada é sempre fixo, para o ffmpeg nunca adivinhar o que o ficheiro é.
export function formatoGravado(mime = "", nome = "") {
  if (/webm/i.test(mime) || /\.webm$/i.test(nome)) return "webm";
  if (/^audio\/(mp4|x-m4a|aac)/i.test(mime) || /\.m4a$/i.test(nome)) return "mp4";
  return "";
}

export function paraOgg(entrada, saida, formato) {
  return new Promise((resolve, reject) => {
    ffmpeg(entrada)
      .inputFormat(formato)
      .noVideo()
      .audioCodec("libopus")
      .audioChannels(1)
      .audioFrequency(48000)
      .audioBitrate("32k")
      .format("ogg")
      .outputOptions(["-application", "voip", "-frame_duration", "20"])
      .on("end", resolve)
      .on("error", reject)
      .save(saida);
  });
}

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
        { type: "text", text: "Descreve em uma ou duas frases, em português de Portugal, o que um cliente enviou a um negócio de atendimento. Só o que se vê. Não faças diagnósticos." },
        { type: "image_url", image_url: { url: `data:${mime};base64,${buffer.toString("base64")}` } }
      ]
    }]
  });
  return response.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
