import { Octokit } from '@octokit/rest';

// Modified to accept token directly, removing reliance on process.env

const getOctokit = (token: string) => {
  if (!token) {
    throw new Error("GITHUB_TOKEN is missing. Please provide it in configuration.");
  }
  return new Octokit({ auth: token });
};

export async function getIssues(token: string, owner: string, repo: string) {
  try {
    const octokit = getOctokit(token);
    const { data } = await octokit.issues.listForRepo({
      owner,
      repo,
      state: 'open',
    });

    return data.map(issue => ({
      number: issue.number,
      title: issue.title,
      url: issue.html_url,
      body: issue.body,
    }));
  } catch (err: any) {
    return { error: `Failed to fetch issues: ${err.message}` };
  }
}

export async function postComment(token: string, owner: string, repo: string, issueNumber: number, body: string) {
  try {
    const octokit = getOctokit(token);
    const { data } = await octokit.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });
    return {
      status: 'success',
      commentUrl: data.html_url
    };
  } catch (err: any) {
    return { error: `Failed to post comment: ${err.message}` };
  }
}

export async function getPullRequestDiff(token: string, owner: string, repo: string, pullNumber: number) {
  try {
    const octokit = getOctokit(token);
    // Use the specific media type to get the diff
    const { data } = await octokit.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
      mediaType: {
        format: "diff",
      },
    });

    // data here is the diff string because of the mediaType
    return { diff: data };
  } catch (err: any) {
    return { error: `Failed to fetch PR diff: ${err.message}` };
  }
}
