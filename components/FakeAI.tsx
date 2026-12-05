"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { certifications } from "@/lib/certifications";
import { projects, skills } from "@/lib/portfolioData";
import { CONTACT_EMAIL, CONTACT_PHONE } from "@/lib/contact";

type Message = {
  role: "user" | "ai";
  content: string;
};

const APPRENTICESHIP_ANSWER =
  "Since October 2026 Braxton has been a part-time Software Engineer Apprentice at Clear Measure, Inc., on a flexible schedule, working on software engineering tasks assigned directly by Jeffrey Palermo. You can see it on the Experience floor.";
const MENTORSHIP_ANSWER =
  "Braxton has been mentored by Jeffrey Palermo since September 2026. His notes from their discussions on software architecture are on the Early Dev floor.";
// every certification by name: "the A", "the A and the B", "the A, the B and the C"
const CERTIFICATION_NAMES = certifications.map((c) => `the ${c.title}`);
const CERTIFICATION_ANSWER = `Yes — Braxton holds ${
  CERTIFICATION_NAMES.length > 1
    ? `${CERTIFICATION_NAMES.slice(0, -1).join(", ")} and ${CERTIFICATION_NAMES[CERTIFICATION_NAMES.length - 1]}`
    : CERTIFICATION_NAMES[0]
}. You can view ${CERTIFICATION_NAMES.length > 1 ? "them" : "it"} on the Certifications page.`;

/*
 * What the Octopus Deploy certification teaches. The facts, and most of the wording, are those of its entry in
 * lib/certifications.ts, which follows the "Octopus + Azure" note in lib/growthNotes.ts: change them there first, then
 * here. The entry's title is read from the data, so the answers still name it, and still link to it, if it is renamed.
 */
const OCTOPUS_CERT =
  certifications.find((c) => c.slug === "octopus-deploy")?.title ?? "Octopus Deploy Certifications";
const OCTOPUS_ANSWER = `Yes — Braxton learned Octopus Deploy in Octopus Fundamentals, one of the four parts of his ${OCTOPUS_CERT} (the other three are GitOps courses). It covers the Octopus Way and the main building blocks: projects, environments, releases, deployments, runbooks, and variables. He put it to work in his Octopus + Azure project on the Early Dev floor, where Octopus creates a release from the .NET 11 container image and deploys it to Azure Container Apps.`;
const GITOPS_ANSWER = `Yes — Braxton learned GitOps across three courses in his ${OCTOPUS_CERT}: GitOps Fundamentals (GitOps principles with Argo CD and Argo Rollouts, including progressive delivery), GitOps at Scale (managing apps across QA, staging, and production, and knowing which version is where), and GitOps Enterprise (multi-tenant Argo CD and preview environments).`;
const ARGO_ANSWER = `Yes — Braxton learned Argo CD and Argo Rollouts in his ${OCTOPUS_CERT}: GitOps Fundamentals taught GitOps principles with both, including progressive delivery, and GitOps Enterprise covers multi-tenant Argo CD.`;
const GITOPS_ENTERPRISE_ANSWER = `Yes — Braxton learned multi-tenant Argo CD and preview environments in GitOps Enterprise, part of his ${OCTOPUS_CERT}.`;

/* ================= KNOWLEDGE BASE ================= */
const knowledgeBase = {
  languages: {
    python:
      "Yes — Braxton has extensive Python experience from multiple projects including his Student Risk Prediction System and Stateful Browser Automation Engine.",

    java:
      "Yes — Braxton has Java experience from his Chat Server and D&D Character Builder projects.",

    rust:
      "Yes — Braxton has Rust experience from SammyOS, where he used it to build the backend core of a cross-platform desktop productivity platform.",

    html:
      "Yes — Braxton has HTML experience from his File Manager UI project.",

    sql:
      "Yes — Braxton has SQL experience from his D&D Character Builder Database System.",

    javascript:
      "Yes — Braxton has vanilla JavaScript and DOM manipulation experience from his File Manager UI project — a framework-free build with its own hand-rolled virtual filesystem.",

    csharp:
      "Yes — Braxton has C# experience from his TaskFlow project, an ASP.NET Core Web API built in Onion Architecture and deployed to Azure App Service.",

    // "C#" normalizes down to just "c" (the # is stripped as punctuation),
    // so this single-letter alias is what actually catches someone typing
    // "C#" on its own rather than a full sentence.
    c: "Yes — Braxton has C# experience from his TaskFlow project, an ASP.NET Core Web API built in Onion Architecture and deployed to Azure App Service.",
  },

  frameworks: {
    springboot:
      "Yes — Braxton has Spring Boot backend experience from his D&D Character Builder Database System.",

    react:
      "Yes — Braxton has React experience from this portfolio site (built with Next.js and React) and SammyOS's Next.js frontend.",

    nextjs:
      "Yes — Braxton has Next.js experience from SammyOS and this portfolio site.",

    tauri:
      "Yes — Braxton has Tauri experience from SammyOS, where he used it to build a cross-platform desktop application combining a Rust backend with a Next.js frontend.",

    zustand:
      "Yes — Braxton has Zustand state management experience from SammyOS.",

    redis:
      "Yes — Braxton has Redis experience from SammyOS, using Upstash for serverless key-value storage and caching.",

    upstash:
      "Yes — Braxton has Upstash (serverless Redis) experience from SammyOS.",

    streamlit:
      "Yes — Braxton has Streamlit dashboard and web app experience from his Student Risk Prediction System.",

    playwright:
      "Yes — Braxton has Playwright browser automation experience from his Stateful Browser Automation Engine.",

    chromium:
      "Yes — Braxton has Chromium automation experience from his Stateful Browser Automation Engine.",

    shap:
      "Yes — Braxton has SHAP explainability experience from his Student Risk Prediction System's analysis notebook, identifying each student's top individual risk factors.",

    llama3:
      "Yes — Braxton has Llama 3 integration experience from his Student Risk Prediction System.",

    nova:
      "Yes — Braxton has Nova LLM integration experience from his Student Risk Prediction System.",

    scikitlearn:
      "Yes — Braxton has Scikit-learn experience from his Student Risk Prediction System.",

    llama:
      "Yes — Braxton has Llama 3 LLM integration experience from his Student Risk Prediction System.",

    novallm:
      "Yes — Braxton has Nova LLM integration experience from his Student Risk Prediction System.",

    llmintegration:
      "Yes — Braxton has large language model integration experience using Nova and Llama 3.",

    frontenddesign:
      "Yes — Braxton has frontend design experience from his File Manager UI project.",

    aspnetcore:
      "Yes — Braxton has ASP.NET Core experience from his TaskFlow project, a Web API built in Onion Architecture with a fully separate Domain, Application, Infrastructure, and Api layer.",

    dotnet:
      "Yes — Braxton has .NET experience from his TaskFlow project, an ASP.NET Core Web API deployed live on Azure App Service.",

    efcore:
      "Yes — Braxton has Entity Framework Core experience from his TaskFlow project, using EF Core with SQLite for persistence.",

    entityframework:
      "Yes — Braxton has Entity Framework Core experience from his TaskFlow project, using EF Core with SQLite for persistence.",

    sqlite:
      "Yes — Braxton has SQLite experience from his TaskFlow project, persisting data on Azure App Service's disk.",

    githubactions:
      "Yes — Braxton has GitHub Actions experience from his TaskFlow project, where he built a CI/CD pipeline that builds, tests, and deploys straight to Azure App Service on every push.",
  },

  concepts: {
    machinelearning:
      "Yes — Braxton has machine learning experience from his Student Risk Prediction System.",

    ml:
      "Yes — Braxton has machine learning experience from his Student Risk Prediction System.",

    randomforest:
      "Yes — Braxton has Random Forest model experience from his Student Risk Prediction System.",

    featureengineering:
      "Yes — Braxton has feature engineering experience from his Student Risk Prediction System.",

    datascience:
      "Yes — Braxton has data science experience from his Student Risk Prediction System.",

    datavisualization:
      "Yes — Braxton has data visualization experience from his Student Risk Prediction System.",

    datasets:
      "Yes — Braxton has real-world dataset handling experience using the OULAD dataset in his Student Risk Prediction System.",

    datasetanalysis:
      "Yes — Braxton has dataset analysis experience from his Student Risk Prediction System.",

    ai:
      "Yes — Braxton has AI integration experience from his Student Risk Prediction System and SammyOS.",

    explainability:
      "Yes — Braxton has AI explainability and feature importance analysis experience using SHAP.",

    featureimportance:
      "Yes — Braxton has feature importance analysis experience using SHAP in his Student Risk Prediction System.",

    llm:
      "Yes — Braxton has large language model integration experience using Nova and Llama 3, as well as multi-LLM routing in SammyOS.",

    multillm:
      "Yes — Braxton has multi-LLM routing experience from SammyOS, intelligently routing tasks across multiple language models.",

    llmrouting:
      "Yes — Braxton has LLM routing and orchestration experience from SammyOS.",

    contextaware:
      "Yes — Braxton has context-aware system design experience from SammyOS, a productivity platform that adapts to user context in real time.",

    desktopapp:
      "Yes — Braxton has cross-platform desktop application experience from SammyOS using Tauri.",

    systemsprogramming:
      "Yes — Braxton has systems programming experience from SammyOS using Rust for the backend core.",

    statemanagement:
      "Yes — Braxton has frontend state management experience from SammyOS using Zustand.",

    caching:
      "Yes — Braxton has caching and key-value store experience from SammyOS using Redis via Upstash.",

    productivity:
      "Yes — Braxton has experience building AI-powered productivity tools from SammyOS.",

    sammyos:
      "SammyOS is Braxton's most ambitious personal project — a context-aware AI productivity platform built with Tauri, Next.js, Rust, Zustand, Redis (Upstash), and multi-LLM routing.",

    insightgeneration:
      "Yes — Braxton has AI-driven insight generation experience using LLM integration.",

    backend:
      "Yes — Braxton has backend engineering experience from projects including his D&D Character Builder, Chat Server, and SammyOS.",

    modularbackend:
      "Yes — Braxton has modular backend structure experience from his Student Risk Prediction System and backend projects.",

    frontend:
      "Yes — Braxton has frontend development experience from his File Manager UI project and SammyOS.",

    fullstack:
      "Yes — Braxton has full-stack development experience from his D&D Character Builder Database System and SammyOS.",

    fullstackintegration:
      "Yes — Braxton has full-stack integration experience from his D&D Character Builder Database System.",

    mvc:
      "Yes — Braxton has MVC architecture experience from his D&D Character Builder Database System.",

    database:
      "Yes — Braxton has relational database design experience from his D&D Character Builder Database System.",

    relationalmodeling:
      "Yes — Braxton has relational database modeling experience from his D&D Character Builder Database System.",

    networking:
      "Yes — Braxton has networking experience from his Chat Server project.",

    sockets:
      "Yes — Braxton has socket programming experience from his Chat Server project.",

    clientserver:
      "Yes — Braxton has client-server architecture experience from his Chat Server project.",

    realtime:
      "Yes — Braxton has real-time messaging system experience from his Chat Server project.",

    networkdesign:
      "Yes — Braxton has network communication design experience from his Chat Server project.",

    multiclient:
      "Yes — Braxton has multi-client handling experience from his Chat Server project.",

    automation:
      "Yes — Braxton has automation workflow design experience from his Stateful Browser Automation Engine.",

    processautomation:
      "Yes — Braxton has process automation experience from his Stateful Browser Automation Engine.",

    workflowoptimization:
      "Yes — Braxton has workflow optimization experience from automation and frontend projects.",

    sessionmanagement:
      "Yes — Braxton has persistent session management experience from his Stateful Browser Automation Engine.",

    authentication:
      "Yes — Braxton has stateful authentication system experience from his Stateful Browser Automation Engine.",

    dynamicweb:
      "Yes — Braxton has dynamic web interaction experience from his Stateful Browser Automation Engine.",

    browserdebugging:
      "Yes — Braxton has browser workflow debugging experience from Playwright automation systems.",

    reusablesoftware:
      "Yes — Braxton has reusable software design experience from automation and backend projects.",

    uiux:
      "Yes — Braxton has UI/UX design experience from his File Manager UI project.",

    responsive:
      "Yes — Braxton has responsive frontend design experience from his File Manager UI project.",

    responsiveui:
      "Yes — Braxton has responsive UI system design experience from his File Manager UI project.",

    componentarchitecture:
      "Yes — Braxton has component-based architecture experience from React and Next.js frontend projects.",

    userinterface:
      "Yes — Braxton has user interface design experience from frontend and UI/UX projects.",

    designsystems:
      "Yes — Braxton has design consistency system experience from frontend UI/UX projects.",

    debugging:
      "Yes — Braxton has debugging experience across backend systems, automation tools, and frontend applications.",

    frontenddebugging:
      "Yes — Braxton has frontend debugging experience from React and UI development projects.",

    github:
      "Yes — Braxton has GitHub workflow and project management experience across multiple projects.",

    documentation:
      "Yes — Braxton has software documentation experience from multiple development projects.",

    research:
      "Yes — Braxton has research and technical documentation experience from multiple software projects.",

    datadriven:
      "Yes — Braxton has data-driven decision-making experience from machine learning and analytics projects.",

    criticalthinking:
      "Yes — Braxton has demonstrated critical thinking skills through machine learning and systems engineering projects.",

    strategicplanning:
      "Yes — Braxton has strategic planning experience from long-term software project development.",

    teamwork:
      "Yes — Braxton has teamwork and collaboration experience from group software engineering projects.",

    creativity:
      "Yes — Braxton has creative thinking experience demonstrated through UI/UX and software design projects.",

    security:
      "Yes — Braxton has basic security testing experience from his D&D Character Builder project.",

    softwarearchitecture:
      "Yes — Braxton has software architecture experience across backend, automation, ML systems, and SammyOS.",

    systemarchitecture:
      "Yes — Braxton has system architecture experience from backend, full-stack, and desktop development projects.",

    problemsolving:
      "Yes — Braxton has strong problem solving and innovation skills demonstrated through multiple engineering projects.",

    javadevelopment:
      "Yes — Braxton has Java development experience from his Chat Server and D&D Character Builder projects.",

    commandline:
      "Yes — Braxton has command-line application design experience from backend and networking projects.",

    projectstructuring:
      "Yes — Braxton has project structuring experience across multiple software engineering projects.",

    mlpipeline:
      "Yes — Braxton has machine learning pipeline design experience from his Student Risk Prediction System.",

    pythonarchitecture:
      "Yes — Braxton has Python project architecture experience from multiple software engineering projects.",

    dashboards:
      "Yes — Braxton has Streamlit dashboard development experience from his Student Risk Prediction System.",

    webapps:
      "Yes — Braxton has experience building interactive ML web applications using Streamlit.",

    predictionui:
      "Yes — Braxton has experience designing real-time prediction user interfaces using Streamlit.",

    riskprediction:
      "Yes — Braxton has experience building risk probability prediction systems in his Student Risk Prediction System.",

    oulad:
      "Yes — Braxton has experience working with the real-world OULAD educational dataset.",

    taskflow:
      "TaskFlow is Braxton's ASP.NET Core Web API built in Onion Architecture (the layering pattern originated by Jeffrey Palermo of Clear Measure) and deployed live to Azure App Service. Beyond the code, it's a real story of diagnosing Azure Policy region restrictions, an Azure DevOps Conditional Access block, and an App Service quota exhaustion — all documented in its Field Notes.",

    onionarchitecture:
      "Yes — Braxton has Onion Architecture experience from his TaskFlow project, structured into Domain, Application, Infrastructure, and Api layers with dependencies pointing strictly inward.",

    cleanarchitecture:
      "Yes — Braxton has Clean/Onion Architecture experience from his TaskFlow project, structured into Domain, Application, Infrastructure, and Api layers with dependencies pointing strictly inward.",

    // Short single-word aliases - "onion architecture" typed as two words
    // already matches onionarchitecture above via the n-gram concatenation,
    // but someone typing just "onion" or "clean" on its own needs its own key.
    onion:
      "Yes — Braxton has Onion Architecture experience from his TaskFlow project, structured into Domain, Application, Infrastructure, and Api layers with dependencies pointing strictly inward.",

    clean:
      "Yes — Braxton has Clean/Onion Architecture experience from his TaskFlow project, structured into Domain, Application, Infrastructure, and Api layers with dependencies pointing strictly inward.",

    // ".NET" normalizes down to just "net" (the period is stripped), and
    // "ASP.NET" alone (without "Core") normalizes to two short words that
    // don't reach dotnet/aspnetcore's exact- or fuzzy-match thresholds.
    net: "Yes — Braxton has .NET experience from his TaskFlow project, an ASP.NET Core Web API deployed live on Azure App Service.",

    aspnet:
      "Yes — Braxton has ASP.NET Core experience from his TaskFlow project, a Web API built in Onion Architecture with a fully separate Domain, Application, Infrastructure, and Api layer.",

    azure:
      "Yes — Braxton has Azure experience from his TaskFlow project, deployed live on Azure App Service with a GitHub Actions CI/CD pipeline.",

    azureappservice:
      "Yes — Braxton has Azure App Service experience from his TaskFlow project, a live ASP.NET Core API running on Azure App Service (Linux).",

    azuredevops:
      "Braxton designed TaskFlow's pipeline for Azure DevOps first, but hit an Azure AD Conditional Access policy blocking Azure DevOps sign-in entirely on his university's tenant. He diagnosed it and rebuilt the pipeline in GitHub Actions instead — the original Azure Pipelines YAML is still in the repo, and the full story is in TaskFlow's Field Notes.",

    azurepolicy:
      "Yes — Braxton has hands-on Azure Policy experience from his TaskFlow project, where he had to read a policy assignment's raw allowed-locations parameter directly to work around an undocumented region restriction.",

    conditionalaccess:
      "Yes — Braxton has direct experience diagnosing Azure AD Conditional Access restrictions from his TaskFlow project, which silently blocked Azure DevOps sign-in across every device tied to his school account.",

    cicd:
      "Yes — Braxton has CI/CD pipeline design experience from his TaskFlow project (GitHub Actions, plus an originally-designed Azure Pipelines YAML) and this portfolio's own deployment.",

    devops:
      "Yes — Braxton has DevOps experience from his TaskFlow project: designing a CI/CD pipeline, diagnosing Azure governance restrictions, and recovering from a production quota-exhaustion incident.",

    testing:
      "Yes — Braxton has automated testing experience from his TaskFlow project: a unit test suite that proves the domain's business rules against an in-memory fake repository, never touching a real database.",

    unittesting:
      "Yes — Braxton has unit testing experience from his TaskFlow project, testing the Application layer against an in-memory fake repository instead of a real database.",

    quota:
      "Yes — Braxton has firsthand experience diagnosing an Azure App Service quota exhaustion on his TaskFlow project: a crash-loop burned through the Free tier's daily compute quota and auto-disabled the site until it reset.",

    region:
      "Yes — Braxton has experience working around Azure region restrictions on his TaskFlow project, where he had to read a policy assignment's raw allowed-locations parameter to find a region his subscription could actually deploy into.",
  },

  // what the Octopus Deploy certification teaches; the answers are written out above the knowledge base
  octopus: {
    octopus: OCTOPUS_ANSWER,
    // "OctopusDeploy" typed as one word; typed as two, "octopus" above already catches it
    octopusdeploy: OCTOPUS_ANSWER,
    // "runbook" and "rollout" are singular on purpose. A keyword of eight letters or more gets two edits of typo
    // leeway, which let "rulebooks" and "callouts" through; the seven-letter forms still catch the plurals.
    runbook: OCTOPUS_ANSWER,
    // deployments are one of the building blocks the answer names. Without these keys the word gets the
    // "not listed" reply, now that it no longer passes for a typo of "employment".
    deployment: OCTOPUS_ANSWER,
    deployments: OCTOPUS_ANSWER,

    gitops: GITOPS_ANSWER,

    // no bare "argo": the typo pass would also fire it for "cargo"
    argocd: ARGO_ANSWER,
    argorollouts: ARGO_ANSWER,
    rollout: ARGO_ANSWER,
    progressivedelivery: ARGO_ANSWER,

    // both spellings: the typo pass only looks at single words, so "multi-tenancy" needs a key of its own
    multitenant: GITOPS_ENTERPRISE_ANSWER,
    multitenancy: GITOPS_ENTERPRISE_ANSWER,
    previewenvironments: GITOPS_ENTERPRISE_ANSWER,
    previewenvironment: GITOPS_ENTERPRISE_ANSWER,
  },

  about: {
    contact: `You can reach Braxton directly at ${CONTACT_EMAIL} or ${CONTACT_PHONE}, or use the contact form on this site.`,
    touch: `You can reach Braxton directly at ${CONTACT_EMAIL} or ${CONTACT_PHONE}, or use the contact form on this site.`,
    reach: `You can reach Braxton directly at ${CONTACT_EMAIL} or ${CONTACT_PHONE}, or use the contact form on this site.`,
    email: `Braxton's email is ${CONTACT_EMAIL}.`,
    phone: `Braxton's phone number is ${CONTACT_PHONE}.`,
    hire: `Reach out at ${CONTACT_EMAIL} or ${CONTACT_PHONE} — he'd be glad to talk.`,

    gpa: "Braxton has a 3.4 general GPA and a 3.6 major GPA, pursuing a B.S. in Software Engineering.",
    education:
      "Braxton is pursuing a B.S. in Software Engineering at Sam Houston State University (SHSU) in Huntsville, Texas, 2024 - present.",
    university: "Braxton attends Sam Houston State University (SHSU) in Huntsville, Texas.",
    shsu: "Braxton attends Sam Houston State University (SHSU) in Huntsville, Texas.",
    degree: "Braxton is pursuing a Bachelor of Science in Software Engineering.",

    experience: APPRENTICESHIP_ANSWER,
    apprenticeship: APPRENTICESHIP_ANSWER,
    apprentice: APPRENTICESHIP_ANSWER,
    internship: APPRENTICESHIP_ANSWER,
    job: APPRENTICESHIP_ANSWER,
    employment: APPRENTICESHIP_ANSWER,
    employer: APPRENTICESHIP_ANSWER,
    clearmeasure: APPRENTICESHIP_ANSWER,

    mentor: MENTORSHIP_ANSWER,
    mentorship: MENTORSHIP_ANSWER,
    palermo: MENTORSHIP_ANSWER,
    jeffrey: MENTORSHIP_ANSWER,

    certification: CERTIFICATION_ANSWER,
    certifications: CERTIFICATION_ANSWER,
    certificate: CERTIFICATION_ANSWER,
  },
};

const FALLBACK =
  "That topic isn't explicitly listed, but I can help with his skills, projects, education, experience, certifications, or how to get in touch.";

/* ================= LINKIFYING PROJECT/CERT/SKILL MENTIONS =================
 * The chat only ever says one of a small, fixed set of sentences (the
 * knowledgeBase strings above, plus FALLBACK and the opening note) - never
 * arbitrary text - so it's safe to scan those sentences for literal mentions
 * of a project, certification, or skill and turn just that word/phrase into
 * a real link, without needing an LLM in the loop.
 *
 * Projects and certifications get colored + underlined (obviously
 * clickable); skills stay visually identical to plain text - just
 * clickable - per how the Skills panel already treats them elsewhere. */
type LinkKind = "project" | "cert" | "skill";
type LinkTerm = { phrase: string; href: string; kind: LinkKind };

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PROJECT_TERMS: LinkTerm[] = projects.flatMap((p) =>
  Array.from(new Set([p.title, p.short])).map((phrase) => ({ phrase, href: p.href, kind: "project" as const }))
);

const CERT_TERMS: LinkTerm[] = certifications.map((c) => ({
  phrase: c.title,
  href: `/certifications/${c.slug}`,
  kind: "cert" as const,
}));

function skillHref(name: string): string | undefined {
  return [...skills.technical, ...skills.interpersonal, ...skills.professional].find((s) => s.name === name)?.href;
}

// The shorter phrase actually used in the knowledgeBase prose above, mapped
// to the full skill name it represents (so its href can't drift out of sync
// with the Skills panel's own data). Deliberately not exhaustive: a skill
// with no confident, unambiguous match here just stays plain text, same as
// before - the only downside of an omission is a missed convenience, not a
// wrong link.
const SKILL_PHRASES: { phrase: string; skillName: string }[] = [
  { phrase: "Python", skillName: "Python" },
  { phrase: "Java", skillName: "Java" },
  { phrase: "SQL", skillName: "SQL & Relational Databases" },
  { phrase: "Client-Server Architecture", skillName: "Client-Server Architecture" },
  { phrase: "Networking", skillName: "Networking & Socket Programming" },
  { phrase: "Machine Learning", skillName: "Machine Learning (Random Forest)" },
  { phrase: "Random Forest", skillName: "Machine Learning (Random Forest)" },
  { phrase: "Feature Engineering", skillName: "Feature Engineering" },
  { phrase: "SHAP", skillName: "Model Explainability (SHAP)" },
  { phrase: "Playwright", skillName: "Browser Automation (Playwright / Chromium)" },
  { phrase: "Streamlit", skillName: "Streamlit Web Apps" },
  { phrase: "Chromium", skillName: "Browser Automation (Playwright / Chromium)" },
  { phrase: "Database Design", skillName: "Database Design" },
  { phrase: "UI/UX", skillName: "Vanilla JavaScript & DOM" },
  { phrase: "Data Visualization", skillName: "Data Visualization (Tableau)" },
  { phrase: "Tableau", skillName: "Data Visualization (Tableau)" },
  { phrase: "Software Architecture", skillName: "Software Architecture" },
  { phrase: "React", skillName: "React & Next.js Development" },
  { phrase: "Rust", skillName: "Rust (Systems Programming)" },
  { phrase: "Tauri", skillName: "Tauri Desktop App Development" },
  { phrase: "Redis", skillName: "Redis / Upstash (Caching & Rate Limiting)" },
  { phrase: "Multi-LLM", skillName: "Multi-LLM Integration & Provider Routing" },
  { phrase: "Teamwork", skillName: "Teamwork & Collaboration" },
  { phrase: "Critical Thinking", skillName: "Critical Thinking" },
  { phrase: "Problem Solving", skillName: "Problem Solving & Innovation" },
  { phrase: "Research", skillName: "Research & Documentation" },
  { phrase: "Creative Thinking", skillName: "Creative Thinking" },
  { phrase: "Data-Driven", skillName: "Data-Driven Decision Making" },
  { phrase: "Stakeholder Communication", skillName: "Stakeholder Communication" },
  { phrase: "GitHub Workflow", skillName: "GitHub Workflow" },
  { phrase: "Process Automation", skillName: "Process Automation" },
  { phrase: "Strategic Planning", skillName: "Strategic Planning" },
  { phrase: "Workflow Optimization", skillName: "Workflow Optimization" },
  { phrase: "MVC Architecture", skillName: "MVC Architecture" },
  { phrase: "C#", skillName: "C# & ASP.NET Core" },
  { phrase: "ASP.NET Core", skillName: "C# & ASP.NET Core" },
  { phrase: "Onion Architecture", skillName: "Onion / Clean Architecture" },
  { phrase: "Azure App Service", skillName: "Azure App Service & CI/CD Pipelines" },
  { phrase: "Azure Policy", skillName: "Cloud Governance & Policy Troubleshooting" },
  { phrase: "Conditional Access", skillName: "Cloud Governance & Policy Troubleshooting" },
  { phrase: "GitHub Actions", skillName: "Azure App Service & CI/CD Pipelines" },
];

const SKILL_TERMS: LinkTerm[] = SKILL_PHRASES.flatMap(({ phrase, skillName }) => {
  const href = skillHref(skillName);
  return href ? [{ phrase, href, kind: "skill" as const }] : [];
});

// Longest phrase first, so e.g. the full "Stateful Browser Automation
// Engine" title wins over any shorter alternative that could also start
// matching at the same position.
const ALL_TERMS: LinkTerm[] = [...PROJECT_TERMS, ...CERT_TERMS, ...SKILL_TERMS].sort(
  (a, b) => b.phrase.length - a.phrase.length
);

const LINK_PATTERN = ALL_TERMS.length
  ? new RegExp(`\\b(${ALL_TERMS.map((t) => escapeRegExp(t.phrase)).join("|")})\\b`, "gi")
  : null;

// Built lazily on first use (not at module scope) so a page that never
// opens the chat pays nothing at import time. Iterates ALL_TERMS in its
// existing longest-first order and never overwrites an existing key, so a
// lookup returns the exact same first match Array.prototype.find used to -
// including the duplicate-phrase case that motivated the longest-first sort.
let termByLower: Map<string, LinkTerm> | null = null;

function findTerm(matchedText: string): LinkTerm | undefined {
  if (!termByLower) {
    termByLower = new Map();
    for (const t of ALL_TERMS) {
      const key = t.phrase.toLowerCase();
      if (!termByLower.has(key)) termByLower.set(key, t);
    }
  }
  return termByLower.get(matchedText.toLowerCase());
}

/** Splits an AI message into plain text and clickable Link nodes wherever it
 * names a project, certification, or skill. */
function linkifyMessage(text: string, onNavigate: () => void): React.ReactNode {
  if (!LINK_PATTERN) return text;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  LINK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_PATTERN.exec(text))) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const term = findTerm(match[0]);
    if (term) {
      nodes.push(
        <Link
          key={key++}
          href={term.href}
          onClick={onNavigate}
          className={term.kind === "skill" ? "cursor-pointer" : "text-blue-400 underline hover:text-blue-300"}
        >
          {match[0]}
        </Link>
      );
    } else {
      nodes.push(match[0]);
    }
    lastIndex = LINK_PATTERN.lastIndex;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/* ================= MATCHING ================= */
// Case/punctuation-insensitive: lowercase, and every non-alphanumeric character
// (spaces, periods, slashes, question marks...) becomes a word break. This is
// what lets "Next.js", "next js", and "nextjs" all resolve the same way, and -
// combined with matching whole *phrases* rather than raw substrings - is what
// stops "java" from firing inside "javascript", or "ai" from firing inside
// "email": neither is a standalone word/phrase in the message.
function normalize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

// Small, dependency-free edit distance - just enough to forgive a single
// typo/transposition ("pyhton", "reactjs" -> "react") without getting loose
// enough to match unrelated short words.
function editDistance(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      // count a swapped adjacent pair ("pyhton" -> "python") as a single edit,
      // not two - it's one of the most common typing slips there is, and
      // plain Levenshtein would otherwise price it the same as two unrelated
      // substitutions and miss it under a strict threshold.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[a.length][b.length];
}

const MAX_PHRASE_WORDS = 3;
// High enough that pasting a whole tech-stack tagline ("C# • ASP.NET Core •
// Onion Architecture • EF Core • Azure App Service • GitHub Actions") still
// surfaces every topic instead of the first 3 crowding out the rest - a
// focused single-topic question naturally never comes close to this cap.
const MAX_MATCHES = 8;
// Everyday words that sit within typo distance of a keyword without being a typo of it. Each one brought up an answer
// nobody asked for:
//   "teach", "each" -> "reach"       "what does the certification teach?" also gave the contact answer
//   "reach"         -> "react"       "how do I reach him?" also gave the React answer
//   "react"         -> "reach"       the same pair the other way round: "react" also gave the contact answer
//   "clear"         -> "clean"       "Clear Measure" also gave the Clean Architecture answer
//   "deployment"    -> "employment"  "deployment" gave the apprenticeship answer
//   "employment"    -> "deployment"  the same pair the other way round, now that "deployment" is a keyword
// A word listed here still matches a keyword it spells exactly.
const NOT_TYPOS = new Set(["teach", "each", "reach", "react", "clear", "deployment", "employment"]);

/** Finds up to MAX_MATCHES knowledge-base answers for a user message: exact
 * phrase matches first (checked as contiguous 1-3 word runs, squashed, so
 * multi-word keys like "springboot" match "spring boot" typed either way),
 * then a light typo-tolerant pass over single words for anything still
 * unmatched. Longer keywords get a little more spelling leeway since a
 * one-character slip matters less on a long word than a short one. */
let kbEntries: [string, string][] | null = null;

function findMatches(input: string): string[] {
  const words = normalize(input);
  if (words.length === 0) return [];

  const phrases = new Set<string>();
  for (let n = 1; n <= MAX_PHRASE_WORDS; n++) {
    for (let i = 0; i + n <= words.length; i++) {
      phrases.add(words.slice(i, i + n).join(""));
    }
  }

  const matches: string[] = [];
  const seen = new Set<string>();

  // knowledgeBase is a static nested object literal, so Object.values/entries
  // always visit the same (key, answer) pairs in the same order on every
  // call - flattening it once instead of re-walking the nested structure
  // (and re-allocating an entries array for every one of its ~160 keys) on
  // every message sent.
  if (!kbEntries) kbEntries = Object.values(knowledgeBase).flatMap((g) => Object.entries(g));

  for (const [key, answer] of kbEntries) {
    if (seen.has(answer)) continue;

    const exact = phrases.has(key);
    // Edit distance can change a string's length by at most 1 per operation
    // (insert/delete ±1, substitute/transpose 0), so distance(a, b) is always
    // >= |a.length - b.length|. Skipping any word whose length already rules
    // out landing within maxEdits avoids building and filling a full DP
    // matrix for a comparison that's mathematically guaranteed to fail.
    const maxEdits = key.length >= 8 ? 2 : 1;
    const fuzzy =
      !exact &&
      key.length >= 4 &&
      words.some(
        (w) =>
          w.length >= 4 &&
          !NOT_TYPOS.has(w) &&
          Math.abs(w.length - key.length) <= maxEdits &&
          editDistance(w, key) <= maxEdits
      );

    if (exact || fuzzy) {
      matches.push(answer);
      seen.add(answer);
      if (matches.length >= MAX_MATCHES) break;
    }
  }

  return matches;
}

export default function FakeAI() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Auto-scroll to latest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const openChat = () => {
    setOpen(true);
    setMessages((prev) =>
      prev.length === 0
        ? [
            {
              role: "ai",
              content:
                "Quick note: I may not include every detail of Braxton's experience. For full accuracy, please review his project pages alongside using this assistant.",
            },
          ]
        : prev
    );
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const handleSend = () => {
    if (!input.trim()) return;

    const matches = findMatches(input);
    const response = matches.length > 0 ? matches.join("\n\n") : FALLBACK;

    setMessages((prev) => [...prev, { role: "user", content: input }]);

    setTimeout(() => {
      setMessages((prev) => [...prev, { role: "ai", content: response }]);
    }, 300);

    setInput("");
  };

  // Clicking a linked project/cert/skill inside a message navigates there -
  // close the chat first so it doesn't sit on top of the page just loaded.
  const closeOnNavigate = () => setOpen(false);

  return (
    <>
      {/* ================= FLOATING BUBBLE ================= */}
      <AnimatePresence>
        {!open && (
          <motion.button
            key="bubble"
            onClick={openChat}
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
            className="
              fixed bottom-6 right-6
              w-14 h-14 rounded-full
              bg-zinc-700 text-white
              font-bold
              shadow-lg shadow-black/40
              hover:bg-zinc-600 transition-colors
              z-50
            "
          >
            AI
          </motion.button>
        )}
      </AnimatePresence>

      {/* ================= CHAT WINDOW ================= */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="chat"
            initial={{ opacity: 0, scale: 0.85, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 24 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            style={{ transformOrigin: "bottom right" }}
            className="
              fixed bottom-6 right-6
              w-80 h-96
              bg-black text-white
              border border-white
              rounded-xl
              flex flex-col
              z-50
              shadow-2xl
            "
          >
            {/* HEADER */}
            <div className="flex justify-between items-center p-3 border-b border-white">
              <h2 className="text-sm font-semibold">
                Portfolio Assistant
              </h2>

              <button
                onClick={() => setOpen(false)}
                className="text-xl font-bold hover:scale-125 transition"
              >
                ✕
              </button>
            </div>

            {/* MESSAGES */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`text-sm p-2 rounded-lg max-w-[85%] whitespace-pre-line ${
                    m.role === "user"
                      ? "ml-auto bg-white text-black"
                      : "mr-auto bg-zinc-800 text-white"
                  }`}
                >
                  {m.role === "ai" ? linkifyMessage(m.content, closeOnNavigate) : m.content}
                </div>
              ))}

              <div ref={chatEndRef} />
            </div>

            {/* INPUT */}
            <div className="p-2 border-t border-white flex gap-2">
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSend();
                }}
                className="flex-1 p-2 bg-black border border-white text-white rounded"
                placeholder="Ask about skills..."
              />

              <button
                onClick={handleSend}
                className="px-3 border border-white rounded hover:bg-white hover:text-black"
              >
                Send
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
