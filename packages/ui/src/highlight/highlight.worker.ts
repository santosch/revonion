import type { Language } from "../model/language";
import { tokenizeCode } from "./tokenizer";

// The highlighting worker: tokenizes one piece of code per message and answers with its id.

export interface TokenizeRequest {
  id: number;
  code: string;
  lang: Language;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<TokenizeRequest>) => void) | null;
  postMessage(message: unknown): void;
};

scope.onmessage = ({ data: { id, code, lang } }) => {
  void tokenizeCode(code, lang).then((tokens) => scope.postMessage({ id, tokens }));
};
