'use strict';

const vscode = require('vscode');
const path = require('path');

// The file part is lazy (.+?) because a Windows path "C:\…" contains a colon itself.
// Newer binutils (ESP32, RP2040) put the section between line and message: "code.ino:5:(.text.loop+0x3): …".
const GCC_PATTERN = /^(?<file>.+?):(?<line>\d+):(?:(?<column>\d+):)? (?<severity>fatal error|error|warning|note): (?<message>.*)$/;
const LINKER_PATTERN = /^(?<file>.+?):(?<line>\d+):(?:\([^)]*\):)? (?<message>undefined reference to .*)$/;

const SEVERITIES = {
    'fatal error': vscode.DiagnosticSeverity.Error,
    error: vscode.DiagnosticSeverity.Error,
    warning: vscode.DiagnosticSeverity.Warning,
    note: vscode.DiagnosticSeverity.Information,
};

const collectionsByProjectDir = new Map();


// VS Code shows the entries of all collections of a file together, so one project never removes those of another
const reportProblems = (project, compilerOutput) => {
    const collection = ensureProblemCollection(project);
    const diagnosticsByFile = parseProblems(compilerOutput, project.dir);

    collection.clear();

    for (const [file, diagnostics] of diagnosticsByFile) {
        collection.set(vscode.Uri.file(file), diagnostics);
    }
};

const ensureProblemCollection = (project) => {
    if (!collectionsByProjectDir.has(project.dir)) {
        collectionsByProjectDir.set(project.dir, vscode.languages.createDiagnosticCollection('arduino'));
    }

    return collectionsByProjectDir.get(project.dir);
};

const disposeProblems = () => {
    for (const collection of collectionsByProjectDir.values()) {
        collection.dispose();
    }

    collectionsByProjectDir.clear();
};

const parseProblems = (compilerOutput, projectDir) => {
    const uniqueProblems = getUniqueProblems(compilerOutput, projectDir);
    const diagnosticsByFile = new Map();

    for (const problem of uniqueProblems) {
        const diagnostics = diagnosticsByFile.get(problem.file) ?? [];

        diagnostics.push(createDiagnostic(problem));
        diagnosticsByFile.set(problem.file, diagnostics);
    }

    return diagnosticsByFile;
};

// gcc reports some problems twice (preprocessing and compiling)
const getUniqueProblems = (compilerOutput, projectDir) => {
    const problemsByKey = new Map();

    for (const line of compilerOutput.split(/\r?\n/)) {
        const problem = matchProblemLine(line);

        if (!problem) {
            continue;
        }

        const file = path.resolve(projectDir, problem.file);
        const problemParts = [
            file,
            problem.line,
            problem.column,
            problem.message,
        ];
        const problemKey = problemParts.join('|');

        problemsByKey.set(problemKey, {
            ...problem,
            file,
        });
    }

    return [...problemsByKey.values()];
};

const matchProblemLine = (line) => {
    const match = line.match(GCC_PATTERN) ?? line.match(LINKER_PATTERN);

    return match?.groups;
};

const createDiagnostic = (problem) => {
    const { line, column = '1', severity = 'error', message } = problem;
    const lineIndex = Number(line) - 1;
    const columnIndex = Math.max(Number(column) - 1, 0);
    const range = new vscode.Range(lineIndex, columnIndex, lineIndex, columnIndex);

    const diagnostic = new vscode.Diagnostic(range, message, SEVERITIES[severity]);

    diagnostic.source = 'arduino';

    return diagnostic;
};

module.exports = {
    reportProblems,
    disposeProblems,
    parseProblems,
};
