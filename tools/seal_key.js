// ITS 키를 암호화해 GitHub Pages 판에 싣는다. 푸는 열쇠는 전용 링크에만 있고 저장소에는 올라가지 않는다
// 사용법: node tools/seal_key.js 만든폴더      링크를 바꾸려면 ITS 에서 키를 새로 받고 data/saved/pages_code.txt 를 지운 뒤 다시 실행한다
const fs = require("fs"), path = require("path"), { randomBytes, createCipheriv } = require("crypto"), root = path.join(__dirname, "..");
const key = fs.readFileSync(path.join(root, "its_key.txt"), "utf8").replace(/^\uFEFF/, "").trim(), file = path.join(root, "data", "saved", "pages_code.txt");
if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString("base64url"));
const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(fs.readFileSync(file, "utf8").trim(), "base64url"), iv), ct = Buffer.concat([c.update(key, "utf8"), c.final(), c.getAuthTag()]);
fs.writeFileSync(path.join(process.argv[2], "data", "key.json"), JSON.stringify({ iv: iv.toString("base64"), ct: ct.toString("base64") }));
