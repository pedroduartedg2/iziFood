// Quem responde pelo iziFood nos textos legais. Nome, documento e e-mail vêm das variáveis da Vercel.
export const EMPRESA = import.meta.env.VITE_LEGAL_NOME || "iziLabs";
export const DOCUMENTO = import.meta.env.VITE_LEGAL_DOCUMENTO || "";
export const EMAIL = import.meta.env.VITE_CONTATO_EMAIL || "";

/** Mude junto com o texto. Fica gravada em cada conta nova, para saber o que a pessoa aceitou. */
export const VERSAO_TERMOS = "2026-12-23.4";
export const ATUALIZADO_EM = "23 de dezembro de 2026";

/** Condições que o entregador aceita no cadastro. Mude junto com o texto em Documentos.tsx. */
export const VERSAO_ACEITE = "2026-12-23";
