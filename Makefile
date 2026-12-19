# Test kit for the preview token chain. "make" or "make help" lists the targets.
#
# Options, given on the command line, e.g. make test GREP="Read-only" PROJECT=guards:
#   CORE      core checkout for make setup; for make test and make playwright: link it first
#   CORES     core checkouts for make versions, the first one is linked at the end
#   RERUN     checkouts of CORES that make versions runs again although results/ has a run of them, or "all"
#   VARIANT   hosts and settings: cross-site, cross-site-fe-none, cross-site-be-lax, cross-site-be-none, cookie-name,
#             cookie-domain or cookie-domain-sys; see README, "Variants"
#   ENGINE    firefox or webkit instead of chromium; make setup ENGINES="chromium firefox webkit" installs them
#   GREP      only tests whose title matches
#   PROJECT   only one project: guards, admin-live or editor-workspace
#   ARGS      more options for "playwright test", e.g. ARGS=--headed
#   WORKERS   tests at the same time, default 3, with HEADED 1
#   HEADED    "1" shows the browser and the test list while the tests run
#   SLOWMO    pause in ms before each browser action, e.g. SLOWMO=500 to follow a HEADED run
#   RUNS      runs for make compare and make report: folders in results/ or "last"
#   N         copies for make mutation, default 2
#   KEEP      folders in results/ that make clean keeps, e.g. the runs of a comparison and the comparison
#   KEEP_RUNS runs that each command keeps besides the newest comparison and its runs, default 3
#   CLEAN     "no" keeps all old runs

SHELL := /bin/bash
export VARIANT
export ENGINE
export ENGINES
.DEFAULT_GOAL := help
.PHONY: help setup deploy test playwright versions compare report show clean mutation

N ?= 2
# A HEADED run shows one browser at a time
ifneq ($(HEADED),)
export WORKERS ?= 1
endif
PLAYWRIGHT_ARGS = $(if $(HEADED),--headed) $(if $(GREP),--grep "$(GREP)") $(if $(PROJECT),--project "*$(PROJECT)") $(ARGS)

help: ## List the targets
	@sed -n 's/^\([a-z-]*\):.*## \(.*\)/  make \1\t\2/p' $(MAKEFILE_LIST) | expand -t 22
	@echo
	@sed -n '3,20p' $(MAKEFILE_LIST) | sed 's/^# \{0,1\}/  /'

setup: ## Link the core checkout CORE and build the test instance
	@lib/setup.sh "$(CORE)"

deploy: ## Build the mini site again
	@lib/run.sh deploy

test: ## Build the mini site, then run the Playwright tests (CORE=<checkout> links it first)
	@$(if $(CORE),lib/setup.sh "$(CORE)" &&) lib/run.sh all $(PLAYWRIGHT_ARGS)

playwright: ## Run the Playwright tests without building the mini site (CORE=<checkout> links it first)
	@$(if $(CORE),lib/setup.sh "$(CORE)" &&) lib/run.sh tests $(PLAYWRIGHT_ARGS)

versions: ## Compare CORES; runs the tests only for a checkout without a fitting run in results/
	@lib/versions.sh $(CORES) -- $(PLAYWRIGHT_ARGS)

compare: ## Summary of RUNS, default the last two, and the address of the comparison page
	@lib/run.sh compare $(RUNS)

report: ## One Playwright HTML report of RUNS, default the last run
	@lib/run.sh report $(RUNS)

show: ## Print the address of the comparison page and results/, https://results.<project>.ddev.site/
	@lib/run.sh show

clean: ## Remove the runs, comparisons and reports in results/, except the folders in KEEP
	@lib/run.sh clean $(KEEP)

mutation: ## Remove each guard in N copies of the core and check that a test fails (slow)
	@lib/run.sh mutation $(N)
