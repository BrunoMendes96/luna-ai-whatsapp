import assert from "assert";
import crypto from "crypto";
import { detectAppointment } from "./appointment.js";
import * as auth from "./auth.js";
import { mergeSettings, slotsFor, cleanSettings, isHoliday, normalizeWhen, polir, problemaNaMarcacao } from "./businesses.js";

assert.equal(detectAppointment("Quero piercing dia 5 às 15h").service, "Piercing");
assert.ok(detectAppointment("pode marcar 25/05 as 15"));
assert.ok(detectAppointment("12/06 15:00"));
assert.equal(detectAppointment("tenho 1/2 dúvida, mas 2 orelhas"), null);
assert.equal(detectAppointment("vocês fazem agendamento?"), null);

process.env.JWT_SECRET = "segredo-de-teste";
const user = { email: "a@b.test", name: "A", role: "agent" };
assert.ok(auth.verifyToken(auth.signSession(user)));
assert.equal(auth.verifyToken(auth.signMedia(user)), null);
assert.equal(auth.verifyToken("lixo"), null);

const hash = await auth.hashPassword("x1");
assert.ok(await auth.checkPassword("x1", hash));
assert.ok(await auth.checkPassword("x1", "x1"));
assert.equal(await auth.checkPassword("x2", hash), false);
assert.equal(await auth.checkPassword("", ""), false);

const sig = "sha256=" + crypto.createHmac("sha256", "s").update("{}").digest("hex");
assert.ok(auth.validSignature(Buffer.from("{}"), sig, "s"));
assert.equal(auth.validSignature(Buffer.from("{ }"), sig, "s"), false);
assert.equal(auth.validSignature(Buffer.from("{}"), sig, ""), false);

assert.ok(auth.isWeak("123456"));
assert.ok(auth.isWeak(undefined));
assert.equal(auth.isWeak("uma-senha-longa"), false);

const loja = mergeSettings("demo_piercing");
const vagas = slotsFor(loja, "2030-01-08", [{ confirmed: true, appointment_date: "2030-01-08 11:00" }]);
assert.equal(vagas[0].livre, false);
assert.equal(vagas[1].livre, true);
assert.equal(slotsFor(loja, "2029-12-31", []).length, 0); // segunda: fechado
assert.throws(() => cleanSettings({ horario: { dias: [1], abre: "19:00", fecha: "09:00", duracao: 60 } }));
assert.throws(() => cleanSettings({ horario: loja.horario, precos: [["", 5]] }));

assert.equal(isHoliday("2026-12-25"), true);
assert.equal(isHoliday("2027-03-26"), true); // Sexta-feira Santa
assert.equal(isHoliday("2027-03-29"), false);
assert.equal(normalizeWhen("28/12 15h", "2026-12-01"), "2026-12-28 15:00");
assert.equal(normalizeWhen("3/1 às 9:30", "2026-12-01"), "2027-01-03 09:30");
assert.equal(normalizeWhen("amanhã"), null);
assert.equal(slotsFor(loja, "2030-01-02", [{ confirmed: true, appointment_date: "2/1 11h15", created_at: "2029-12-30" }])[0].livre, false);

assert.equal(polir("Que horário prefiras, 10h ou 14h?"), "Que horário preferes, 10h ou 14h?");
assert.equal(polir("Marco o que prefiras."), "Marco o que prefiras.");
const limpo = cleanSettings({ nome: " Barbearia ", horario: { dias: [1], abre: "10:00", fecha: "18:00", duracao: 30 }, phoneNumberId: "1" });
assert.equal(limpo.nome, "Barbearia");
assert.equal("ramo" in limpo, false);
assert.equal("phoneNumberId" in limpo, false);
const dia = mergeSettings("default_company", { horario: { dias: [2], abre: "10:00", fecha: "19:00", duracao: 60 }, precos: [["Tattoo", 15.5]] });
const longa = [{ confirmed: true, appointment_date: "2027-01-05 10:30", duration: 180 }];
assert.match(problemaNaMarcacao(dia, "2027-01-05 13:00", 60, longa), /Já há/);
assert.equal(problemaNaMarcacao(dia, "2027-01-05 13:30", 60, longa), "");
assert.match(problemaNaMarcacao(dia, "2027-01-05 18:00", 120, []), /fora do horário/);
assert.equal(slotsFor(dia, "2027-01-05", longa).filter((s) => !s.livre).length, 4);
assert.equal(cleanSettings({ ...dia, precos: [["Tattoo", "15,50"]] }).precos[0][1], 15.5);

console.log("OK");

const { isInline, limiter } = await import("./auth.js");
assert.equal(isInline("image/jpeg"), true);
assert.equal(isInline("audio/ogg; codecs=opus"), true);
for (const bad of ["text/html", "image/svg+xml", "application/xhtml+xml", ""]) assert.equal(isInline(bad), false);
const tries = limiter(2, 1000);
tries.fail("a", 0); tries.fail("a", 1);
assert.equal(tries.blocked("a", 2), true);
assert.equal(tries.blocked("a", 2000), false);
console.log("OK segurança");

const { detectAppointment: pede } = await import("./appointment.js");
for (const texto of ["Posso ir amanhã às 10h?", "quinta às 17h", "sábado 15:30"]) assert.ok(pede(texto), texto);
for (const texto of ["Têm vaga amanhã?", "são 2 às vezes"]) assert.equal(pede(texto), null, texto);
console.log("OK marcações");

assert.equal(cleanSettings({ ...dia, whatsapp: "+351 912 345 678<x>" }).whatsapp, "+351 912 345 678");
console.log("OK whatsapp");

// fora do horário ou em dia fechado continua a aparecer na agenda
assert.equal(slotsFor(loja, "2030-01-08", [{ confirmed: true, appointment_date: "2030-01-08 22:15" }]).at(-1).hora, "22:15");
assert.equal(slotsFor(loja, "2029-12-31", [{ confirmed: true, appointment_date: "2029-12-31 10:00" }]).length, 1);
console.log("OK hora livre");

const { dentroDaJanela } = await import("./businesses.js");
const agora = Date.parse("2030-01-02T12:00:00Z");
assert.equal(dentroDaJanela("2030-01-01T13:00:00Z", agora), true);
assert.equal(dentroDaJanela("2030-01-01T11:00:00Z", agora), false);
assert.equal(dentroDaJanela(undefined, agora), false);
console.log("OK 24 horas");

const { pedidoDeMarcacao } = await import("./appointment.js");
const cliente = (content, created_at = "2030-01-07T10:00:00Z") => ({ role: "user", content, created_at }); // segunda-feira
assert.deepEqual(pedidoDeMarcacao([cliente("Pode ser amanhã?"), cliente("Às 10h")]), { data: "2030-01-08", hora: "10:00", novo: true });
assert.equal(pedidoDeMarcacao([cliente("amanhã às 07:30")]).hora, "07:30");
assert.equal(pedidoDeMarcacao([cliente("piercing na sobrancelha amanhã às 15h")]).servico, "Piercing");
assert.deepEqual(pedidoDeMarcacao([cliente("quinta às 3 da tarde")]), { data: "2030-01-10", hora: "15:00", novo: true });
assert.equal(pedidoDeMarcacao([cliente("dia 3 às 17h30")]).data, "2030-02-03");
assert.equal(pedidoDeMarcacao([cliente("amanhã às 10h"), cliente("obrigado")]).novo, false);
assert.equal(pedidoDeMarcacao([cliente("amanhã"), { role: "assistant", content: "Marcação confirmada 😊" }, cliente("às 10h")]).data, "");
const audio = pedidoDeMarcacao([
  { role: "user", content: "[Áudio] quero uma marcação para amanhã, às três horas", created_at: "2026-12-23T12:00:00Z" },
  { role: "assistant", content: "Tenho às 14h, 15h e 16h. Preferes 15h?" },
  { role: "user", content: "Sim", created_at: "2026-12-23T12:01:00Z" }
]);
assert.deepEqual(audio, { data: "2026-12-24", hora: "15:00", novo: true });
assert.equal(pedidoDeMarcacao([{ role: "user", content: "quero furar o nariz, ou melhor, piercing na língua amanhã às 15h" }]).zona, "na língua");

assert.equal(pedidoDeMarcacao([{ role: "user", content: "quero marcar para sexta-feira para 1 da tarde" }]).hora, "13:00");
const orelha = pedidoDeMarcacao([{ role: "user", content: "Quero colocar um piercing no na orelha" }]);
assert.deepEqual([orelha.servico, orelha.zona], ["Piercing", "na orelha"]);
console.log("OK pedido");

// áudio gravado no iPhone (mp4) tem de sair em ogg
const { formatoGravado, paraMp3 } = await import("./media.js");
const { execFileSync } = await import("child_process");
const fs = await import("fs");
const os = await import("os");
const { default: ffmpegBin } = await import("ffmpeg-static");
assert.equal(formatoGravado("audio/mp4", "audio.m4a"), "mp4");
assert.equal(formatoGravado("audio/webm;codecs=opus", "audio.webm"), "webm");
assert.equal(formatoGravado("image/jpeg", "foto.jpg"), "");
const gravado = `${os.tmpdir()}/luna-teste-${process.pid}.m4a`;
execFileSync(ffmpegBin, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=1", "-movflags", "frag_keyframe+empty_moov", gravado]);
await paraMp3(gravado, `${gravado}.mp3`, "mp4");
assert.equal(fs.readFileSync(`${gravado}.mp3`).subarray(0, 3).toString(), "ID3");
for (const f of [gravado, `${gravado}.mp3`]) fs.rmSync(f, { force: true });
const { nextFreeSlots: vagasDe } = await import("./businesses.js");
const linhasHoje = vagasDe({ horario: { dias: [0, 1, 2, 3, 4, 5, 6], abre: "09:00", fecha: "19:00", duracao: 30 } }, [], new Date("2030-01-08T15:20:00Z"));
assert.ok(!linhasHoje[0].includes("11:00"), "hora passada não é vaga");
console.log("OK áudio");

// Equipa: a hora de uma pessoa não ocupa a outra; o que não tem profissional ocupa todas.
const equipa = { horario: { dias: [0, 1, 2, 3, 4, 5, 6], abre: "09:00", fecha: "19:00", duracao: 30 }, profissionais: ["Ana", "Rui"] };
const daAna = [{ confirmed: true, appointment_date: "2030-01-08 10:00", duration: 30, professional: "Ana" }];
assert.match(problemaNaMarcacao(equipa, "2030-01-08 10:00", 30, daAna, "Ana"), /Já há/);
assert.equal(problemaNaMarcacao(equipa, "2030-01-08 10:00", 30, daAna, "Rui"), "");
assert.match(problemaNaMarcacao(equipa, "2030-01-08 10:00", 30, [{ ...daAna[0], professional: null }], "Rui"), /Já há/);
console.log("OK equipa");
