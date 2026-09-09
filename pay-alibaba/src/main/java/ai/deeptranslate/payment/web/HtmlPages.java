package ai.deeptranslate.payment.web;

public final class HtmlPages {
    private HtmlPages() {
    }

    public static String statusPage(String title, String message, String licenseKey) {
        String licenseBlock = licenseKey == null ? "" : """
            <div class="license">
              <div class="label">永久版授权码</div>
              <code id="licenseKey">%s</code>
              <button type="button" onclick="navigator.clipboard.writeText(document.getElementById('licenseKey').textContent)">复制授权码</button>
              <p>返回扩展设置 → 永久买断，粘贴授权码完成激活。</p>
            </div>
            """.formatted(escape(licenseKey));
        return """
            <!doctype html>
            <html lang="zh-CN">
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width,initial-scale=1">
              <title>%s</title>
              <style>
                :root{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172033;background:#f6f8fb}
                body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box}
                main{width:min(620px,100%%);background:#fff;border:1px solid #e5e9f2;border-radius:18px;padding:32px;box-shadow:0 18px 48px rgba(26,39,72,.09)}
                h1{font-size:24px;margin:0 0 12px}p{line-height:1.65;color:#59647a}.license{margin-top:24px;padding:20px;background:#f2f6ff;border-radius:14px}
                .label{font-size:13px;color:#667085;margin-bottom:8px}code{display:block;overflow-wrap:anywhere;font-size:15px;color:#1348b8;margin-bottom:14px}
                button{border:0;border-radius:10px;background:#1677ff;color:#fff;padding:10px 18px;cursor:pointer;font-weight:600}
              </style>
            </head>
            <body><main><h1>%s</h1><p>%s</p>%s</main></body>
            </html>
            """.formatted(escape(title), escape(title), escape(message), licenseBlock);
    }

    private static String escape(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&#39;");
    }
}
