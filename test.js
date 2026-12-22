import assert from "assert";
import crypto from "crypto";
import { detectAppointment } from "./appointment.js";
import * as auth from "./auth.js";
import { mergeSettings, slotsFor, cleanSettings } from "./businesses.js";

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
const vagas = slotsFor(loja, "2030-01-01", [{ confirmed: true, appointment_date: "2030-01-01 11:00" }]);
assert.equal(vagas[0].livre, false);
assert.equal(vagas[1].livre, true);
assert.equal(slotsFor(loja, "2029-12-31", []).length, 0); // segunda: fechado
assert.throws(() => cleanSettings({ horario: { dias: [1], abre: "19:00", fecha: "09:00", duracao: 60 } }));
assert.throws(() => cleanSettings({ horario: loja.horario, precos: [["", 5]] }));

console.log("OK");
