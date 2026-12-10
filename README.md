# Badeel

Badeel searches Google News RSS for current articles about boycott-related claims and alternatives, and queries Wikipedia and Wikidata for product and company background. Search results are presented with links and snippets; the site does not independently verify claims or declare a product boycotted.

## Run and deploy

The site uses a Vercel serverless function at `/api/search`. Deploy this repository to Vercel; no search API key or payment information is required.

Each search makes live requests to Google News RSS, Wikipedia, and Wikidata. This free setup is not a full-web search: the news feed may miss relevant campaigns or alternatives, the encyclopedia sources do not cover every product, and the RSS feed has no service-level guarantee. If sources return no information, the site says so rather than inferring a boycott status. Vercel's own free-tier limits still apply.
