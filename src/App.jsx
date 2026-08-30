import { useState } from "react";
import "./App.css";

function App() {
  const [idea, setIdea] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  async function analyzeIdea() {
    if (!idea.trim()) return;

    setLoading(true);
    setResult(null);
    setError("");

    try {
      const response = await fetch("/.netlify/functions/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ idea }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Something went wrong");
      }

      setResult(data);

    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app">

      <header>
        <div className="logo">AI Business Autopsy</div>

        <p className="tagline">
          Don't let AI validate your idea. Let it try to kill it.
        </p>
      </header>

      <main>

        {!result && (
          <>
            <section className="hero">

              <h1>
                Will your business idea
                <span> actually survive?</span>
              </h1>

              <p>
                Tell us your idea. Our AI will attack the assumptions,
                identify risks and tell you what you should validate
                before spending money.
              </p>

            </section>

            <section className="input-card">

              <textarea
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                placeholder="Example: I want to start an online business selling customized fridge magnets..."
              />

              <button
                onClick={analyzeIdea}
                disabled={loading}
              >
                {loading
                  ? "Performing business autopsy..."
                  : "🔬 Autopsy My Idea"}
              </button>

              {error && (
                <div className="error">
                  {error}
                </div>
              )}

            </section>
          </>
        )}

        {result && (
          <section className="results">

            <button
              className="back"
              onClick={() => setResult(null)}
            >
              ← Analyze another idea
            </button>

            <div className="score-card">

              <div className="score">
                {result.overallScore}
                <small>/100</small>
              </div>

              <h2>{result.verdict}</h2>

              <p>{result.oneLineVerdict}</p>

            </div>

            <div className="metrics">

              <Metric
                name="Market Demand"
                value={result.marketDemand}
              />

              <Metric
                name="Competition"
                value={result.competition}
              />

              <Metric
                name="Customer Pain"
                value={result.customerPain}
              />

              <Metric
                name="Differentiation"
                value={result.differentiation}
              />

              <Metric
                name="Pricing Potential"
                value={result.pricingPotential}
              />

              <Metric
                name="Startup Difficulty"
                value={result.startupDifficulty}
              />

            </div>

            <ResultSection
              title="Biggest Assumptions"
              items={result.biggestAssumptions}
            />

            <ResultSection
              title="Biggest Risks"
              items={result.biggestRisks}
            />

            <ResultSection
              title="Failure Scenarios"
              items={result.failureScenarios}
            />

            <ResultSection
              title="Validation Experiments"
              items={result.validationExperiments}
            />

            <div className="text-card">

              <h3>Ideal Customer</h3>

              <p>{result.idealCustomer}</p>

            </div>

            <div className="text-card">

              <h3>Better Version of Your Idea</h3>

              <p>{result.betterVersion}</p>

            </div>

            <ResultSection
              title="Your First 30 Days"
              items={result.first30Days}
            />

          </section>
        )}

      </main>

      <footer>
        AI Business Autopsy · Your idea deserves skepticism.
      </footer>

    </div>
  );
}

function Metric({ name, value }) {
  return (
    <div className="metric">

      <span>{name}</span>

      <strong>{value}/100</strong>

      <div className="bar">
        <div style={{ width: `${value}%` }} />
      </div>

    </div>
  );
}

function ResultSection({ title, items }) {

  return (
    <div className="result-section">

      <h3>{title}</h3>

      <ul>
        {items?.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>

    </div>
  );
}

export default App;