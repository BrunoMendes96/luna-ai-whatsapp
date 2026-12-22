import assert from "assert";
import crypto from "crypto";
import { detectAppointment } from "./appointment.js";
import * as auth from "./auth.js";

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

console.log("OK");
