//! Downloads a block list and checks it the way the app does, with the key
//! built into the app: `cargo run -p pontra-core --example check_list -- <url>`.

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let url = std::env::args().nth(1).unwrap_or_else(|| "https://pontra.dev/v1/blocklist".into());
    let list: pontra_core::blocklist::SignedList = reqwest::get(&url).await?.error_for_status()?.json().await?;
    let ok = pontra_core::blocklist::verify(&list, &pontra_core::blocklist::PUBLIC_KEY);
    println!(
        "version {} · {} domains · {}",
        list.version,
        list.domains.len(),
        if ok { "signature OK, the app accepts it" } else { "BAD signature, the app ignores it" }
    );
    if !ok {
        std::process::exit(1);
    }
    Ok(())
}
