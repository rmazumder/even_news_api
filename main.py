from flask import Flask, jsonify, abort, request

import db

app = Flask(__name__)
db.init_db()


@app.route("/")
def root():
    return jsonify({
        "name": "News API",
        "endpoints": [
            "GET    /categories",
            "GET    /categories/<category>/news",
            "GET    /news",
            "GET    /news/<news_id>",
            "POST   /news",
            "PATCH  /news/<news_id>",
            "DELETE /news/<news_id>",
        ],
    })


@app.route("/categories")
def list_categories():
    cats = db.all_categories()
    return jsonify({"categories": cats, "count": len(cats)})


@app.route("/categories/<category>/news")
def news_by_category(category):
    items = db.news_by_category(category)
    if not items:
        abort(404, description=f"Category '{category}' not found")
    return jsonify({"category": category.lower(), "count": len(items), "news": items})


@app.route("/news")
def list_all_news():
    items = db.all_news()
    return jsonify({"count": len(items), "news": items})


@app.route("/news/<int:news_id>")
def get_news(news_id):
    item = db.get_news(news_id)
    if not item:
        abort(404, description=f"News id {news_id} not found")
    return jsonify(item)


@app.route("/news", methods=["POST"])
def create_news():
    body = request.get_json(silent=True) or {}
    required = ("category", "heading", "description", "details")
    missing = [f for f in required if not body.get(f)]
    if missing:
        abort(400, description=f"Missing required fields: {', '.join(missing)}")
    item = db.insert_news(body["category"], body["heading"], body["description"], body["details"])
    return jsonify(item), 201


@app.route("/news/<int:news_id>", methods=["PATCH"])
def update_news(news_id):
    if not db.get_news(news_id):
        abort(404, description=f"News id {news_id} not found")
    body = request.get_json(silent=True) or {}
    return jsonify(db.update_news(news_id, body))


@app.route("/news/<int:news_id>", methods=["DELETE"])
def delete_news(news_id):
    if not db.delete_news(news_id):
        abort(404, description=f"News id {news_id} not found")
    return "", 204


@app.errorhandler(400)
@app.errorhandler(404)
def handle_error(e):
    return jsonify({"error": str(e.description)}), e.code


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5050, debug=True)
