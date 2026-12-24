import acai from "../../imagens/comida-acai.webp";
import doces from "../../imagens/comida-doces.webp";
import japonesa from "../../imagens/comida-japonesa.webp";
import marmita from "../../imagens/comida-marmita.webp";
import pizza from "../../imagens/comida-pizza.webp";
import salgados from "../../imagens/comida-salgados.webp";
import burger from "../../imagens/burger.webp";

export type TipoDeLoja = "pizza" | "lanches" | "marmita" | "acai" | "japonesa" | "doces" | "salgados";

interface Exemplo { nome: string; foto: string; secao: string; itens: [nome: string, detalhe: string, centavos: number][] }

/** O que aparece no cardápio e no pedido de exemplo, conforme o tipo da loja. */
export const EXEMPLOS: Record<TipoDeLoja, Exemplo> = {
  pizza: { nome: "Pizzaria", foto: pizza, secao: "Pizzas", itens: [
    ["Meio a meio grande", "Calabresa e marguerita, 8 fatias", 5490], ["Quatro queijos", "Média, 6 fatias", 4590], ["Refrigerante 2 L", "Gelado", 1400]] },
  lanches: { nome: "Lanchonete ou hamburgueria", foto: burger, secao: "Lanches", itens: [
    ["Duplo com cebola", "Dois burgers e cebola caramelizada", 3290], ["Batata frita", "Porção para dois", 1890], ["Refrigerante lata", "350 ml, gelado", 650]] },
  marmita: { nome: "Restaurante ou marmitaria", foto: marmita, secao: "Marmitas", itens: [
    ["Marmita de bife", "Arroz, feijão, farofa e fritas", 2490], ["Marmita de frango", "Arroz, feijão e salada", 2290], ["Suco de laranja", "500 ml", 900]] },
  acai: { nome: "Açaí ou sorveteria", foto: acai, secao: "Açaí no copo", itens: [
    ["Açaí 500 ml", "Banana, morango e granola", 2190], ["Açaí 300 ml", "Escolha 3 acompanhamentos", 1590], ["Água", "500 ml", 400]] },
  japonesa: { nome: "Japonesa", foto: japonesa, secao: "Combinados", itens: [
    ["Combo 18 peças", "Niguiri, uramaki e hot roll", 6490], ["Hot roll", "8 unidades", 2690], ["Chá gelado", "300 ml", 800]] },
  doces: { nome: "Doces e bolos", foto: doces, secao: "Bolos e doces", itens: [
    ["Fatia de brigadeiro", "Com três brigadeiros", 1890], ["Caixa com 12 doces", "Sabores do dia", 3600], ["Café coado", "200 ml", 500]] },
  salgados: { nome: "Salgados e pastéis", foto: salgados, secao: "Salgados", itens: [
    ["Combo de salgados", "3 coxinhas e 2 pastéis", 2990], ["Pastel de carne", "Feito na hora", 1200], ["Caldo de cana", "500 ml", 900]] },
};
