# IA falsa para os testes do chat de suporte. Entende os formatos do
# Google Gemini, da Groq/OpenAI e da Anthropic.
import http.server
import json
import sys


def decidir(sistema, ultima):
    ultima = ultima.lower()
    if "local" in ultima:  # força o assistente interno
        return None
    if "humano" in ultima:
        r = {"resposta": "Claro.", "resolveu": True, "querHumano": True}
    elif "falha" in ultima or "não resolveu" in ultima:
        r = {"resposta": "Não encontrei essa informação.", "resolveu": False, "querHumano": False}
    else:
        r = {"resposta": "Resposta da IA: veja /rankings", "resolveu": True, "querHumano": False}
    return json.dumps(r) if "DIVISÕES" in sistema else "sem contexto"


class Resposta(http.server.BaseHTTPRequestHandler):
    def responder(self, status, corpo=None):
        dados = json.dumps(corpo).encode() if corpo is not None else b""
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_POST(self):
        tamanho = int(self.headers.get("content-length", 0))
        corpo = json.loads(self.rfile.read(tamanho))
        chave = (self.headers.get("x-goog-api-key") or self.headers.get("x-api-key")
                 or self.headers.get("authorization") or "")
        if "chave-de-teste" not in chave:
            return self.responder(401, {"erro": "chave"})

        if ":generateContent" in self.path:  # Gemini
            if "modelo-esgotado" in self.path:
                return self.responder(429, {"erro": "cota"})
            sistema = corpo["systemInstruction"]["parts"][0]["text"]
            ultima = [c for c in corpo["contents"] if c["role"] == "user"][-1]["parts"][0]["text"]
            texto = decidir(sistema, ultima)
            if texto is None:
                return self.responder(500, {"erro": "forçado"})
            return self.responder(200, {"candidates": [{"content": {"role": "model", "parts": [{"text": texto}]}}]})

        if self.path.endswith("/chat/completions"):  # Groq / OpenAI
            sistema = corpo["messages"][0]["content"]
            ultima = [m for m in corpo["messages"] if m["role"] == "user"][-1]["content"]
            texto = decidir(sistema, ultima)
            if texto is None:
                return self.responder(500, {"erro": "forçado"})
            return self.responder(200, {"choices": [{"message": {"role": "assistant", "content": texto}}]})

        # Anthropic
        ultima = [m for m in corpo["messages"] if m["role"] == "user"][-1]["content"]
        texto = decidir(corpo["system"], ultima)
        if texto is None:
            return self.responder(500, {"erro": "forçado"})
        return self.responder(200, {"content": [{"type": "text", "text": texto}]})

    def log_message(self, *args):
        pass


PORTA = int(sys.argv[1]) if len(sys.argv) > 1 else 5099
http.server.ThreadingHTTPServer(("127.0.0.1", PORTA), Resposta).serve_forever()
