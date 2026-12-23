---
title: "Blood: A First Look at a Very Young Language"
date: 2026-12-23
readTime: 6 min read
tags: [Blood, Rust, Systems programming]
summary: Memory safety without lifetime annotations, and side effects you can read in the function signature. It is also early pre-alpha, and its own docs say so.
---

# Blood: A First Look at a Very Young Language

[Blood](https://blood-lang.org) is a systems language from Anomaly, the company behind OpenCode. Kit Langton announced it in November 2026, the public repository appeared on December 12, and v0.0.20 came out today. It compiles to native code and WebAssembly, has no garbage collector, and calls itself "a stupidly fast language for building anything".

This is a reading of the docs, the examples and the benchmark repository, not a report from production. Nobody should have one of those yet. The Blood code below comes from the official docs.

## Effects in the signature

This is the part that interests me most. A function lists the services it uses and the ways it can fail:

```rust
fn save_note(path: str, body: [u8]) -> u64
    needs { std.sys.Fs, std.sys.Clock }
    fails { std.sys.IoError } {
    let ts = std.sys.Clock.now()
    std.sys.Fs.write_atomic(path, body)?
    ts
}
```

You can tell from the first three lines that this function touches the disk, reads the clock and can fail with an I/O error. In TypeScript, none of that shows up in the type. A function returning `Promise<number>` might write a file, call an API or throw anything at all.

It pays off in tests, where `provide` swaps the real services for fakes:

```rust
test "save a note" {
    provide { std.sys.MemFs, std.sys.Clock.Fixed } {
        assert save_note("/a.txt", b"hi")? == 0
    }
}
```

The file system lives in memory and the clock always returns zero. If you have used a dependency injection container, such as the one in AdonisJS, the idea is familiar. The difference is that Blood resolves these calls at compile time, and a service you forgot to declare is a compiler error.

The same mechanism can simulate a failing disk. One of the official examples makes the second write fail, then checks that the original file survived.

## Ownership without lifetimes

Blood keeps the rule Rust programmers know: one writer or many readers. What it drops is the lifetime syntax. Here is the classic example, a function that returns one of two borrowed strings:

```rust
fn longer(x: str, y: str) -> view str {
    if x.len() >= y.len() { x } else { y }
}
```

In Rust you would write this:

```rust
fn longer<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() >= y.len() { x } else { y }
}
```

In Blood, `view` says the result is borrowed, and the compiler works out which arguments it may come from. Parameters are read-only borrows by default, with `mut` for writing and `move` for taking ownership.

There is a price. Closures are second-class, for example: you pass them directly to a call. And the checker is unfinished. The [security policy](https://github.com/anomalyco/blood/blob/HEAD/.github/SECURITY.md) says it "still accepts some unsafe programs". That is the most important sentence in the whole project right now, because it means the memory safety is a goal with known holes, not yet a guarantee.

## Testing is part of the language

Tests can ask for random input. When one fails, the runner looks for a smaller input that fails too:

```rust
fn page_count(rows: u64) -> u64 { rows / 25 }

test "all rows fit on the pages" (seed: u64, mut random: std.Tape) {
    let rows = random.pick(1000)
    assert page_count(rows) * 25 >= rows
}
```

This is a pagination bug most of us have shipped at least once. According to the README, `blood test` first fails with 535 rows and shrinks that down to 1. There is also a model checker in the repository, which explores every state a finite model can reach and shows the shortest path to a broken rule.

Property testing exists for most languages. Having it in the default test runner makes it much more likely that people will use it.

## About "stupidly fast"

The home page claims a regex search 2.37× faster than ripgrep and JSON filtering 15× faster than jq. Those are the project's own numbers, and the [benchmark repository](https://github.com/anomalyco/blood-benchmarks) is more careful than the home page.

It labels its v0.0.17 results "exploratory", because they were measured on a shared cloud VM. Of the six headline suites measured there, one met the project's own bar for a qualified result. It also publishes its losses:

- a cold release build took 62 seconds, against 42 for Cargo
- a dev build after a small edit took 9.5 seconds, against 0.7 for Cargo
- typed JSON parsing was slower than yyjson

Type checking is where it looks strong. The README says that checking a one-line change to a compiler function takes about 0.2 seconds, in a codebase of 3.6 million lines. I would wait for independent measurements before repeating any of these as fact, but publishing the losses is a good sign.

## Who is it for?

The landing page offers a prompt to paste into your coding agent before it shows the install commands, and the repository ships a skill file for agents. Fast checks, explicit effects and strict errors all suit a workflow where a machine writes the code and the compiler pushes back.

Armin Ronacher wrote about this in [A Language For Nobody](https://lucumr.pocoo.org/2026/12/13/a-language-for-nobody/). He puts Blood among the languages now being built largely by agents, for agents, and asks what happens to the communities that used to form around a language. It is a fair question. Rust is good because of its compiler, but also because of the people who spent a decade explaining it.

## Should you try it?

For a weekend, sure. It runs on Apple Silicon Macs with macOS 15 or newer and on Linux, with experimental Windows support:

```bash
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh &&
  sh install.sh
export PATH="$HOME/.blood/bin:$PATH"

blood new hello && cd hello
blood test
blood run
```

For anything that matters, no. There is no backward compatibility before 1.0, the cryptography and TLS are unaudited, and the authors themselves tell you not to use those in production.

Even if Blood goes nowhere, I hope `needs` and `fails` get copied. A signature that admits what a function does to the outside world is something I would like to have in every language I use.
