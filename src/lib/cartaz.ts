import { encode } from "uqr";
import { tema } from "./cores";

/** Desenha um cartaz simples, pronto para imprimir e colar no balcão ou na embalagem. */
export function baixarCartaz(link: string, nome: string, cor: string | null, sobre = "", frase = "Aponte a câmera e faça seu pedido") {
  const tinta = cor ? tema(cor)["--marca-escura"]! : "#4e0880";
  // No papel, o endereço vai sem o que vem depois da interrogação.
  const endereco = link.replace(/^https?:\/\/|\?.*$/g, "");
  const { data, size } = encode(link, { border: 0 });
  const tela = document.createElement("canvas");
  tela.width = 1000;
  tela.height = 1240;
  const c = tela.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 1000, 1240);
  c.fillStyle = tinta;
  c.textAlign = "center";
  c.font = "800 68px 'Cairo Variable', sans-serif";
  c.fillText(nome, 500, 120, 900);
  c.font = "500 40px 'Inter Variable', sans-serif";
  c.fillText(frase, 500, 190, 900);
  const lado = Math.floor(760 / size);
  const x0 = (1000 - lado * size) / 2;
  c.fillStyle = "#000";
  data.forEach((fila, y) => fila.forEach((preto, x) => preto && c.fillRect(x0 + x * lado, 260 + y * lado, lado, lado)));
  c.fillStyle = tinta;
  c.font = "600 38px 'Inter Variable', sans-serif";
  c.fillText(endereco, 500, 1130, 900);
  const a = document.createElement("a");
  a.href = tela.toDataURL("image/png");
  a.download = `qrcode-${[endereco.split("/").pop(), sobre].filter(Boolean).join("-")}.png`;
  a.click();
}
