fetch("https://leetcode.com/graphql", {
  method: "POST",
  headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
  body: JSON.stringify({
    query: "{ upcomingContests { title titleSlug startTime duration } }",
  }),
})
  .then((r) => r.json())
  .then((d) => console.log(JSON.stringify(d, null, 2)))
  .catch((e) => console.log("Error:", e.message));