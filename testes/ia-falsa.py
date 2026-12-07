# IA falsa para os testes do chat de suporte (imita a API de mensagens).
import http.server
import json


class Resposta(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        tamanho = int(self.headers.get("content-length", 0))
        corpo = json.loads(self.rfile.read(tamanho))

        if self.headers.get("x-api-key") != "chave-de-teste":
            self.send_response(401)
            self.end_headers()
            return

        ultima = [m for m in corpo["messages"] if m["role"] == "user"][-1]["content"].lower()

        if "local" in ultima:  # força o assistente interno
            self.send_response(500)
            self.end_headers()
            return

        if "humano" in ultima:
            r = {"resposta": "Claro.", "resolveu": True, "querHumano": True}
        elif "falha" in ultima or "não resolveu" in ultima:
            r = {"resposta": "Não encontrei essa informação.", "resolveu": False, "querHumano": False}
        else:
            r = {"resposta": "Resposta da IA: veja /rankings", "resolveu": True, "querHumano": False}

        texto = json.dumps(r) if "DIVISÕES" in corpo["system"] else "sem contexto"
        saida = json.dumps({"content": [{"type": "text", "text": texto}]}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(saida)

    def log_message(self, *args):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", 5099), Resposta).serve_forever()
