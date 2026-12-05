export interface CertSegment {
  title: string;
  description: string;
  details?: string; // shown when the segment is expanded; falls back to description if omitted
  skills?: string[]; // shown as tags in the expanded view
  series?: string; // the family of courses a part belongs to ("GitOps"); used where a certification is shown as its parts
}

// one course's own certificate picture, for the gallery that closes a certification's detail page
export interface CourseCertificate {
  number: number; // the course's place in the certification, counted from 1
  label: string;
  file: string; // lives in /public
}

export interface Certification {
  slug: string;
  title: string;
  image?: string; // the certificate picture; a certification without one shows its parts in that place instead (laid out for up to four parts)
  badge?: string; // optional small credential badge shown on the card
  badgeAlt?: string; // what the badge is, when it stands for one part and not for the whole certification
  showParts?: boolean; // name every part wherever the certification is listed, not only its title
  tags: string[];
  summary: string;
  segments: CertSegment[];
  courseCertificates?: CourseCertificate[]; // no gallery on the detail page without these
}

export const certifications: Certification[] = [
  {
    slug: "google-data-analytics",
    title: "Google Data Analytics Professional Certificate",
    image: "/Google_Data_Analytics_Professional_Certification.png",
    badge: "/Data_Analytics_Certificate_Badge.png",
    tags: ["SQL", "Data Cleaning", "Visualization", "R"],
    summary:
      "A 9-course professional certificate covering the full data analytics lifecycle, from asking the right questions to communicating insights with real tools used by working analysts.",
    segments: [
      {
        title: "Foundations: Data, Data, Everywhere",
        description:
          "Introduction to the data analytics process: ask, prepare, process, analyze, share, act.",
        details:
          "Built a working mental model of how professional analysts approach ambiguous problems — mapping the full analytics lifecycle and applying it to real business scenarios from day one.",
        skills: ["Analytics Lifecycle", "Spreadsheet Basics", "Analytical Thinking", "Data Ecosystem"],
      },
      {
        title: "Ask Questions to Make Data-Driven Decisions",
        description:
          "Structured thinking, stakeholder communication, and problem definition.",
        details:
          "Practiced turning vague, high-level business requests into precise, answerable analytical questions — the same skill that separates junior analysts from ones stakeholders trust with ambiguous asks.",
        skills: ["Stakeholder Communication", "Problem Scoping", "Structured Thinking", "SMART Questions"],
      },
      {
        title: "Prepare Data for Exploration",
        description:
          "Data types, data bias, data ethics, and working with spreadsheets.",
        details:
          "Learned to critically evaluate a dataset before ever running an analysis — spotting sampling bias, privacy risk, and credibility issues that lead less-trained analysts to confidently wrong conclusions.",
        skills: ["Data Bias Detection", "Data Ethics", "Data Types", "Spreadsheet Organization"],
      },
      {
        title: "Process Data from Dirty to Clean",
        description:
          "SQL fundamentals, data cleaning techniques, and verification workflows.",
        details:
          "Wrote production-style SQL in BigQuery to clean, filter, and validate messy real-world datasets, and built repeatable verification workflows to catch errors before they reach a report.",
        skills: ["SQL", "BigQuery", "Data Cleaning", "Data Verification"],
      },
      {
        title: "Analyze Data to Answer Questions",
        description:
          "Organizing and formatting data, aggregating with SQL, and identifying trends.",
        details:
          "Used SQL joins, aggregations, and window-style logic to pull meaningful trends out of large tables, turning raw rows into insights ready for decision-makers.",
        skills: ["SQL Joins", "Aggregation", "Trend Analysis", "Data Organization"],
      },
      {
        title: "Share Data Through the Art of Visualization",
        description:
          "Data visualization principles, Tableau dashboards, and presenting findings.",
        details:
          "Designed interactive Tableau dashboards with an eye for clarity over decoration — applying core visualization principles to make findings land with non-technical stakeholders in seconds, not minutes.",
        skills: ["Tableau", "Dashboard Design", "Data Storytelling", "Visualization Principles"],
      },
      {
        title: "Data Analysis with R Programming",
        description:
          "R syntax, RStudio, tidyverse packages, and reproducible analysis.",
        details:
          "Programmed end-to-end analyses in R using the tidyverse (dplyr, ggplot2) inside RStudio, producing fully reproducible reports instead of one-off spreadsheet work.",
        skills: ["R", "RStudio", "Tidyverse", "Reproducible Analysis"],
      },
      {
        title: "Capstone: Complete a Case Study",
        description:
          "End-to-end analysis of a real-world dataset, from cleaning to final presentation.",
        details:
          "Independently owned a full case study start to finish — scoped the business task, cleaned and analyzed real data, and delivered a polished final presentation with actionable recommendations, now a live portfolio piece.",
        skills: ["End-to-End Analysis", "Case Study Design", "Portfolio Presentation", "Executive Reporting"],
      },
      {
        title: "Accelerate Your Job Search with AI",
        description:
          "Applying AI tools to resumes, elevator pitches, and job search strategy.",
        details:
          "Learned to use AI tools like Gemini strategically across the job search — sharpening a resume, drafting a compelling elevator pitch, and building a structured search plan aimed at data analytics roles.",
        skills: ["Prompt Engineering", "Resume Optimization", "AI-Assisted Search", "Career Strategy"],
      },
    ],
    courseCertificates: [
      { number: 1, label: "Foundations: Data, Data, Everywhere", file: "/Foundations-Data,Data,Everywhere.png" },
      { number: 2, label: "Ask Questions to Make Data-Driven Decisions", file: "/Ask_Questions_To_MakeData-Driven_Decisions.png" },
      { number: 3, label: "Prepare Data for Exploration", file: "/Prepare_Data_For_Exploration.png" },
      { number: 4, label: "Process Data from Dirty to Clean", file: "/Process_Data_From_Dirty_to_Clean.png" },
      { number: 5, label: "Analyze Data to Answer Questions", file: "/Analyze_Data_to_Answer_Questions.png" },
      { number: 6, label: "Share Data Through the Art of Visualization", file: "/Share_Data_Through_the_Art_of_Visualization.png" },
      { number: 7, label: "Introduction to Data Analysis Using Python", file: "/Introduction_to_Data_Analysis_Using_Python.png" },
      { number: 8, label: "Google Data Analytics Capstone: Complete a Case Study", file: "/Google_Data_Analytics_Capstone-Complete_a_Case_Study.png" },
      { number: 9, label: "Accelerate Your Job Search with AI", file: "/Accelerate_Your_Job_Search_with_AI.png" },
    ],
  },
  {
    // one entry, four parts: the three GitOps courses and Octopus Fundamentals. Its facts come from the
    // "Octopus + Azure" note in growthNotes.ts; keep the two in step. The site assistant repeats them in its own
    // words (the OCTOPUS, GITOPS and ARGO answers in components/FakeAI.tsx): change those when these change.
    slug: "octopus-deploy",
    title: "Octopus Deploy Certifications",
    badge: "/Octopus_Fundamentals_Badge.webp",
    badgeAlt: "Octopus Fundamentals badge",
    showParts: true,
    tags: ["GitOps", "Argo CD", "Argo Rollouts", "Octopus Deploy"],
    summary:
      "A four-part set: GitOps Fundamentals (GitOps principles with Argo CD and Argo Rollouts), GitOps at Scale (apps across QA, staging, and production), GitOps Enterprise (multi-tenant Argo CD and preview environments), and Octopus Fundamentals (the Octopus Way and its building blocks).",
    segments: [
      {
        title: "GitOps Fundamentals",
        series: "GitOps",
        description: "GitOps principles with Argo CD and Argo Rollouts.",
        details:
          "Learned GitOps principles with Argo CD and Argo Rollouts, including progressive delivery.",
        skills: ["GitOps Principles", "Argo CD", "Argo Rollouts", "Progressive Delivery"],
      },
      {
        title: "GitOps at Scale",
        series: "GitOps",
        description: "Managing apps across QA, staging, and production.",
        details:
          "At scale, the work is managing apps across QA, staging, and production, and knowing which version is where.",
        skills: ["QA, Staging, Production", "Which Version Is Where"],
      },
      {
        title: "GitOps Enterprise",
        series: "GitOps",
        description: "Multi-tenant Argo CD and preview environments.",
        details:
          "The enterprise course covers multi-tenant Argo CD and preview environments.",
        skills: ["Multi-Tenant Argo CD", "Preview Environments"],
      },
      {
        title: "Octopus Fundamentals",
        series: "Octopus",
        description: "The Octopus Way and its main building blocks.",
        details:
          "Learned the Octopus Way and the main building blocks: projects, environments, releases, deployments, runbooks, and variables. Put to work in the Octopus + Azure project, where build and release stay separate steps: GitHub Actions builds the .NET 11 container and pushes it to GHCR; Octopus creates a release from that image and deploys it to Azure Container Apps.",
        skills: ["Projects", "Environments", "Releases", "Deployments", "Runbooks", "Variables"],
      },
    ],
  },
];