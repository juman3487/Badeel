# Badeel

Badeel searches Google News RSS for current articles about boycott-related claims and alternatives. It displays whether a matching boycott report was found in the returned articles, with links to those results, and shows possible alternatives from related articles.

## Run and deploy

The site uses a Vercel serverless function at `/api/search`. Deploy this repository to Vercel; no search API key or payment information is required.

Each search makes live requests to Google News RSS. This free setup is not a full-web search: the news feed may miss relevant campaigns or alternatives, and the RSS feed has no service-level guarantee. “No reports found” means the search did not return a matching article; it does not prove that no boycott exists. Search result headlines are not independently verified. Vercel's own free-tier limits still apply.
