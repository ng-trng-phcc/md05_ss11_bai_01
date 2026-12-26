import React from 'react';

const PRODUCTS = [
  { id: 'SKU-1001', name: 'Rikkei DevOps Mug', category: 'electronics', price: '$12.00' },
  { id: 'SKU-1002', name: 'Nginx Reverse Proxy Sticker Pack', category: 'accessories', price: '$5.00' },
  { id: 'SKU-1003', name: 'Loopback Cable (1 m)', category: 'electronics', price: '$9.50' },
];

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const category = params.get('category');
  const page = params.get('page');
  const visible = category ? PRODUCTS.filter((p) => p.category === category) : PRODUCTS;

  return (
    <main className="page">
      <header className="hero">
        <span className="badge">EDUCATIONAL VERIFICATION FIXTURE</span>
        <h1>Rikkei E-Commerce Frontend</h1>
        <p className="subtitle">
          React fixture served on internal loopback port 3000 through Nginx reverse proxy on port 80.
        </p>
        <div className="meta">
          <span>Route: <code>{window.location.pathname}</code></span>
          <span>Query: <code>{window.location.search || '(none)'}</code></span>
          <span>Upstream: <code>127.0.0.1:3000</code></span>
        </div>
      </header>

      <section className="catalog">
        <h2>Product catalog {category ? `(category: ${category})` : ''}{page ? ` — page ${page}` : ''}</h2>
        <div className="grid">
          {visible.map((product) => (
            <article className="card" key={product.id}>
              <div className="sku">{product.id}</div>
              <h3>{product.name}</h3>
              <p className="category">{product.category}</p>
              <p className="price">{product.price}</p>
            </article>
          ))}
        </div>
        {visible.length === 0 && <p className="empty">No products in this category.</p>}
      </section>

      <footer className="footer">
        <p>
          This fixture exists solely to demonstrate HTTP reverse-proxy behavior; it is not a
          production E-commerce application and has no database, checkout or authentication.
        </p>
      </footer>
    </main>
  );
}
