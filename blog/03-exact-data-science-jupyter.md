# Exact data science in Jupyter notebooks

What if your linear regression returned slope = 2, not 1.9999999999998?

Cuneicode ships with a Jupyter kernel. Install it, open a notebook, select the Cuneicode kernel, and every statistical computation uses exact rational arithmetic.

## Setup

```bash
npm install -g cuneicode
cd node_modules/cuneicode
jupyter kernelspec install editors/jupyter --user --name cuneicode
jupyter notebook
# Select "Cuneicode" from the kernel dropdown
```

## Cell 1: Create a dataset

```
mark df = DataSci.dataframe(clay{
  name: ["Alice", "Bob", "Carol", "Dave", "Eve"],
  hours: [40, 35, 45, 30, 38],
  score: [92, 85, 97, 78, 88]
})
inscribe DataSci.shape(df)
-- clay{ rows: 5, cols: 3 }
```

## Cell 2: Exact linear regression

```
mark lr = DataSci.linreg(DataSci.col(df, "hours"), DataSci.col(df, "score"))
inscribe lr.slope
inscribe lr.r_squared
```

The slope is an exact rational fraction. Not a float approximation.

## Cell 3: Merge datasets

```
mark scores = DataSci.dataframe(clay{id: [1,2,3], name: ["a","b","c"]})
mark grades = DataSci.dataframe(clay{id: [1,3], grade: ["A","B"]})
mark joined = DataSci.merge(scores, grades, "id")
inscribe DataSci.to_csv(joined)
```

## Cell 4: Statistical analysis

```
mark data = [23, 45, 12, 67, 34, 89, 56, 78, 90, 11]
inscribe DataSci.mean(data)       -- exact
inscribe DataSci.median(data)     -- exact
inscribe DataSci.std(data)        -- computed from exact variance
inscribe DataSci.percentile(data, 75)
```

## Cell 5: Python interop in the same session

The Cuneicode Jupyter kernel can call Python:

```
mark pi_digits = Python.eval("str(sum(1/k for k in range(1, 10001)))")
inscribe pi_digits
```

This lets you use Python's ecosystem (NumPy, pandas, matplotlib) for visualization while using Cuneicode for the exact computation.

## Why this matters

Every DataFrame library in every language uses IEEE 754 floats. Cuneicode's DataFrame uses exact rationals. When you compute a mean, it's the exact mean — not an approximation. When you compute a regression, the slope is exact. When you join datasets on numeric keys, the comparison is exact.

For exploratory data analysis, this rarely matters. For financial auditing, regulatory compliance, scientific reproducibility, and any context where "the computer rounded differently" is not an acceptable answer — it matters a lot.
