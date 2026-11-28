// Empeche l'ouverture d'une console noire derriere l'application sous Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    omniagenda_lib::run();
}
