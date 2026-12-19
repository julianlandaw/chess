// Stream standard TWIC main lines from Python, one numbered PGN per NUL-delimited record.
// chess.hpp v0.9.12 (MIT), Disservin/chess-library e6ef6b7a54a38534864f4cdafe8354162cd3e23e.
#include "vendor/chess.hpp"
#include <algorithm>
#include <iostream>
#include <vector>

using namespace chess;
using std::string_view;
using std::uint64_t;

// Keep this FNV-1a board fingerprint in sync with docs/positions.js.
// Count only legal en passant targets. Ignore the two move counters.
uint64_t position(const Board& board) {
    uint64_t h = 14695981039346656037ULL;
    auto add = [&](unsigned value) { h = (h ^ value) * 1099511628211ULL; };
    add(board.sideToMove());
    add(board.castlingRights().hashIndex());
    add(board.enpassantSq().index());
    for (int i = 0; i < 64; ++i) add(board.at(Square(i)));
    return h >> 8;
}

bool replay(string_view pgn, std::vector<uint64_t>& keys) {
    auto split = pgn.find("\n\n");
    if (split == string_view::npos) return false;
    auto tags = pgn.substr(0, split);
    Board board;
    if (auto fen = tags.find("[FEN \""); fen != string_view::npos) {
        fen += 6;
        if (!board.setFen(tags.substr(fen, tags.find('"', fen) - fen))) return false;
    }

    int depth = 0;
    keys.clear();
    keys.push_back(position(board));
    auto text = pgn.substr(split + 2);
    while (!text.empty()) {
        const char c = text.front();
        if (c == '{' || c == ';') {
            auto end = text.find(c == '{' ? '}' : '\n');
            if (end == string_view::npos) break;
            text.remove_prefix(end + 1);
            continue;
        }
        if (c == '(' || c == ')') depth += c == '(' ? 1 : -1;
        if (depth || c == ')' || c <= ' ') {
            text.remove_prefix(1);
            continue;
        }
        auto token = text.substr(0, text.find_first_of(" \t\n{}();"));
        if (token.empty()) return false;
        text.remove_prefix(token.size());
        if (auto dot = token.rfind('.'); dot != string_view::npos) token.remove_prefix(dot + 1);
        token = token.substr(0, token.find_first_of("$!?"));
        if (token.empty()) continue;
        if (token == "1-0" || token == "0-1" || token == "1/2-1/2" || token == "*") break;
        const auto move = uci::parseSan(board, token);
        if (move == Move::NO_MOVE) return false;
        board.makeMove<true>(move);
        keys.push_back(position(board));
    }
    return keys.size() > 1;
}

int main() {
    std::ios_base::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::vector<std::vector<uint64_t>> buckets(65536);
    std::string record;
    std::vector<uint64_t> keys;
    unsigned games = 0, variants = 0, skipped = 0;
    while (std::getline(std::cin, record, '\0')) {
        auto id = std::stoul(record);
        if (id >= (1 << 24)) return 2;
        string_view pgn(record);
        pgn.remove_prefix(pgn.find('\n') + 1);
        if (pgn.find("[Variant \"Chess960\"]") != string_view::npos) {
            ++variants;
            continue;
        }
        try {
            if (!replay(pgn, keys)) { ++skipped; continue; }
        } catch (const std::exception&) {
            ++skipped;
            continue;
        }
        ++games;
        std::sort(keys.begin(), keys.end());
        auto end = std::unique(keys.begin(), keys.end());
        for (auto it = keys.begin(); it != end; ++it) {
            // 16 bits select a bucket. Each posting holds 40 more bits and a local game ID.
            buckets[*it >> 40].push_back((*it << 24) | id);
        }
    }
    auto write = [](uint64_t v, unsigned size) {
        for (unsigned i = 0; i < size; ++i) std::cout.put(char(v >> (8 * i)));
    };
    unsigned offset = 0;
    write(offset, 4);
    for (const auto& bucket : buckets) {
        offset += bucket.size();
        write(offset, 4);
    }
    for (const auto& bucket : buckets) for (auto v : bucket) write(v, 8);
    std::cerr << games << " games, " << offset << " positions, " << variants
              << " Chess960, " << skipped << " unplayable\n";
    return std::cout && std::cin.eof() ? 0 : 1;
}
