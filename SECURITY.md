# Security

The optional receiver uses an existing trusted operator connection and a transient Linux service. Review [the host requirements](docs/receiver.md) and listen.py before running it. Keep the capability URL and exports private. Never proxy the viewer or deploy it on a public host.

The portable dashboard runs a built-in simulation or reads an explicitly selected recording file. It has no upload service, hardware controls or live data source. Validation checks shape and limits. It cannot prove who captured a file or whether it was edited. Use a trusted checkout or build the portable HTML yourself. The CSV export is a local download.

Please use GitHub private vulnerability reporting when available. Otherwise open an issue requesting a private contact without posting exploit details, credentials, radio captures, or host information. Use synthetic reproductions only.
